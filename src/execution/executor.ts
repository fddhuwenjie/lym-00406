import { BPlusTree, KeyType } from "../index/bplus_tree";
import { Catalog } from "../catalog/catalog";
import { TableSchema, IndexInfo, Row, RID } from "../catalog/types";
import { HeapTable } from "../catalog/heap_table";
import { BufferPool } from "../storage/buffer_pool";
import { SelectStmt, Expression, SelectColumn, JoinClause, OrderByItem } from "../sql/ast";
import { evaluate, createRowContext, evaluateAggregate, RowContext } from "./evaluator";

export interface QueryResult {
  columns: string[];
  rows: any[][];
  scanType: string;
}

interface ScanRow {
  row: Row;
  rid: RID;
  sourceTable: string;
}

interface IndexMatch {
  index: IndexInfo;
  low: KeyType | null;
  high: KeyType | null;
  exactKey?: KeyType;
}

interface SchemaAlias {
  alias: string;
  schema: TableSchema;
}

export class Executor {
  private catalog: Catalog;
  private bufferPool: BufferPool;

  constructor(catalog: Catalog, bufferPool: BufferPool) {
    this.catalog = catalog;
    this.bufferPool = bufferPool;
  }

  executeSelect(stmt: SelectStmt): QueryResult {
    if (!stmt.from) {
      return this.executeSelectWithoutFrom(stmt);
    }

    const tableSchema = this.catalog.getTable(stmt.from.table);
    if (!tableSchema) throw new Error(`Table '${stmt.from.table}' not found`);
    const heapTable = this.catalog.getHeapTable(stmt.from.table);
    if (!heapTable) throw new Error(`Heap table '${stmt.from.table}' not found`);

    const tableAlias = stmt.from.alias || stmt.from.table;
    const indexes = this.catalog.getIndexesForTable(stmt.from.table);

    let scanRows: ScanRow[];
    let scanType = "seq_scan";

    if (stmt.where && indexes.length > 0) {
      const indexScan = this.tryIndexScan(stmt.where, tableSchema, indexes, heapTable, tableAlias);
      if (indexScan) {
        scanRows = indexScan.rows;
        scanType = indexScan.scanType;
      } else {
        scanRows = heapTable.scan().map(r => ({ row: r.row, rid: r.rid, sourceTable: tableAlias }));
      }
    } else {
      scanRows = heapTable.scan().map(r => ({ row: r.row, rid: r.rid, sourceTable: tableAlias }));
    }

    if (stmt.joins && stmt.joins.length > 0) {
      scanRows = this.executeJoins(scanRows, tableSchema, tableAlias, stmt.joins);
    }

    if (stmt.where) {
      scanRows = scanRows.filter(({ row }) => {
        const ctx = this.buildFullContext(stmt, row, tableSchema, tableAlias);
        return evaluate(stmt.where!, ctx);
      });
    }

    const hasAggregate = this.hasAggregates(stmt.columns) || !!stmt.groupBy;
    if (hasAggregate) {
      return this.executeAggregate(stmt, scanRows, tableSchema, tableAlias, scanType);
    }

    const outputColumns = this.resolveSelectColumns(stmt.columns, tableSchema, tableAlias, stmt);
    const rows = scanRows.map(({ row }) => {
      const ctx = this.buildFullContext(stmt, row, tableSchema, tableAlias);
      return outputColumns.map(col => {
        if (col.expr.type === "star") {
          return row.values;
        }
        return evaluate(col.expr, ctx);
      });
    });

    const columnNames = outputColumns.map(col => col.alias || this.exprToName(col.expr));
    let result = rows;

    if (stmt.orderBy) {
      result = this.applyOrderBy(result, columnNames, stmt.orderBy, stmt, tableSchema, tableAlias, scanRows);
    }

    if (stmt.distinct) {
      const seen = new Set<string>();
      result = result.filter(r => {
        const key = JSON.stringify(r);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    }

    if (stmt.limit !== undefined) {
      const offset = stmt.offset || 0;
      result = result.slice(offset, offset + stmt.limit);
    }

    return { columns: columnNames, rows: result, scanType };
  }

  private executeSelectWithoutFrom(stmt: SelectStmt): QueryResult {
    const ctx: RowContext = new Map();
    const outputColumns = this.resolveSelectColumns(stmt.columns, { name: "", columns: [], firstPage: 0, pageCount: 0 }, "", stmt);
    const rows = [outputColumns.map(col => evaluate(col.expr, ctx))];
    const columnNames = outputColumns.map(col => col.alias || this.exprToName(col.expr));
    return { columns: columnNames, rows, scanType: "none" };
  }

  private tryIndexScan(where: Expression, schema: TableSchema, indexes: IndexInfo[], heapTable: HeapTable, tableAlias: string): { rows: ScanRow[]; scanType: string } | null {
    const indexMatch = this.findIndexForWhere(where, schema, indexes);
    if (!indexMatch) return null;

    const { index, low, high, exactKey } = indexMatch;
    const tree = new BPlusTree(index.rootPage, this.bufferPool, index.unique);

    let indexResults;
    if (exactKey !== undefined) {
      indexResults = tree.rangeSearch(exactKey, exactKey);
    } else {
      indexResults = tree.rangeSearch(low, high);
    }

    const rows: ScanRow[] = [];
    for (const { rid } of indexResults) {
      const row = heapTable.getRow(rid);
      if (row) {
        rows.push({ row, rid, sourceTable: tableAlias });
      }
    }

    return { rows, scanType: `index_scan(${index.name})` };
  }

  private findIndexForWhere(expr: Expression, schema: TableSchema, indexes: IndexInfo[]): IndexMatch | null {
    if (expr.type === "binary") {
      const bin = expr as { type: "binary"; op: string; left: Expression; right: Expression };
      if (bin.op === "AND") {
        const leftResult = this.findIndexForWhere(bin.left, schema, indexes);
        if (leftResult) return leftResult;
        return this.findIndexForWhere(bin.right, schema, indexes);
      }
      if (["=", "<", ">", "<=", ">="].includes(bin.op)) {
        const colName = this.extractColumnName(bin.left);
        if (!colName) return null;
        const index = indexes.find(idx => idx.columns.includes(colName));
        if (!index) return null;
        const val = this.extractLiteralValue(bin.right);
        if (val === undefined) return null;
        switch (bin.op) {
          case "=": return { index, low: null, high: null, exactKey: val };
          case "<": return { index, low: null, high: val };
          case "<=": return { index, low: null, high: val };
          case ">": return { index, low: val, high: null };
          case ">=": return { index, low: val, high: null };
        }
      }
    }
    if (expr.type === "between") {
      const bt = expr as { type: "between"; expr: Expression; low: Expression; high: Expression; not?: boolean };
      const colName = this.extractColumnName(bt.expr);
      if (!colName) return null;
      const index = indexes.find(idx => idx.columns.includes(colName));
      if (!index) return null;
      const low = this.extractLiteralValue(bt.low) ?? null;
      const high = this.extractLiteralValue(bt.high) ?? null;
      return { index, low, high };
    }
    if (expr.type === "in") {
      const ine = expr as { type: "in"; expr: Expression; values: Expression[]; not?: boolean };
      const colName = this.extractColumnName(ine.expr);
      if (!colName || ine.values.length !== 1) return null;
      const index = indexes.find(idx => idx.columns.includes(colName));
      if (!index) return null;
      const val = this.extractLiteralValue(ine.values[0]);
      return { index, low: null, high: null, exactKey: val };
    }
    return null;
  }

  private extractColumnName(expr: Expression): string | null {
    if (expr.type === "column_ref") {
      return (expr as { type: "column_ref"; column: string }).column;
    }
    return null;
  }

  private extractLiteralValue(expr: Expression): KeyType | undefined {
    if (expr.type === "literal") {
      return (expr as { type: "literal"; value: any }).value as KeyType;
    }
    return undefined;
  }

  private executeJoins(leftRows: ScanRow[], leftSchema: TableSchema, leftAlias: string, joins: JoinClause[]): ScanRow[] {
    let currentRows = leftRows;
    let currentSchemas: SchemaAlias[] = [{ alias: leftAlias, schema: leftSchema }];

    for (const join of joins) {
      const rightSchema = this.catalog.getTable(join.table);
      if (!rightSchema) throw new Error(`Table '${join.table}' not found`);
      const rightHeap = this.catalog.getHeapTable(join.table);
      if (!rightHeap) throw new Error(`Heap table '${join.table}' not found`);
      const rightAlias = join.alias || join.table;
      const rightRows = rightHeap.scan();
      const joinedRows: ScanRow[] = [];

      for (const left of currentRows) {
        let matched = false;
        for (const right of rightRows) {
          const ctx = this.buildJoinContext(left.row, right.row, currentSchemas, rightSchema, rightAlias);
          if (!join.on || evaluate(join.on, ctx)) {
            const merged = this.mergeRows(left, right.row, currentSchemas, rightSchema, rightAlias);
            joinedRows.push({ row: merged, rid: left.rid, sourceTable: left.sourceTable });
            matched = true;
          }
        }
        if (join.type === "LEFT" && !matched) {
          const merged = this.mergeRowsWithNull(left, rightSchema, currentSchemas, rightAlias);
          joinedRows.push({ row: merged, rid: left.rid, sourceTable: left.sourceTable });
        }
      }

      currentSchemas.push({ alias: rightAlias, schema: rightSchema });
      currentRows = joinedRows;
    }

    return currentRows;
  }

  private buildJoinContext(leftRow: Row, rightRow: Row, leftSchemas: SchemaAlias[], rightSchema: TableSchema, rightAlias: string): RowContext {
    const ctx: RowContext = new Map();
    let offset = 0;
    for (const { alias, schema } of leftSchemas) {
      for (let i = 0; i < schema.columns.length; i++) {
        ctx.set(schema.columns[i].name, leftRow.values[offset + i]);
        ctx.set(`${alias}.${schema.columns[i].name}`, leftRow.values[offset + i]);
      }
      offset += schema.columns.length;
    }
    for (let i = 0; i < rightSchema.columns.length; i++) {
      ctx.set(rightSchema.columns[i].name, rightRow.values[i]);
      ctx.set(`${rightAlias}.${rightSchema.columns[i].name}`, rightRow.values[i]);
    }
    return ctx;
  }

  private mergeRows(left: ScanRow, rightRow: Row, leftSchemas: SchemaAlias[], rightSchema: TableSchema, rightAlias: string): Row {
    return { values: [...left.row.values, ...rightRow.values] };
  }

  private mergeRowsWithNull(left: ScanRow, rightSchema: TableSchema, leftSchemas: SchemaAlias[], rightAlias: string): Row {
    const nulls = rightSchema.columns.map(() => null);
    return { values: [...left.row.values, ...nulls] };
  }

  private executeAggregate(stmt: SelectStmt, scanRows: ScanRow[], tableSchema: TableSchema, tableAlias: string, scanType: string): QueryResult {
    const groups = new Map<string, Row[]>();

    if (stmt.groupBy) {
      for (const { row } of scanRows) {
        const ctx = this.buildFullContext(stmt, row, tableSchema, tableAlias);
        const groupKey = stmt.groupBy.map(expr => {
          const val = evaluate(expr, ctx);
          return val === null ? "NULL" : String(val);
        }).join("|");
        if (!groups.has(groupKey)) groups.set(groupKey, []);
        groups.get(groupKey)!.push(row);
      }
    } else {
      groups.set("__all__", scanRows.map(r => r.row));
    }

    const outputColumns = this.resolveSelectColumns(stmt.columns, tableSchema, tableAlias, stmt);
    const columnNames = outputColumns.map(col => col.alias || this.exprToName(col.expr));
    const resultRows: any[][] = [];

    for (const [, groupRows] of groups) {
      const resultRow: any[] = [];
      for (const col of outputColumns) {
        if (col.expr.type === "function") {
          const fn = col.expr as { type: "function"; name: string; args: Expression[]; distinct?: boolean };
          const isCountStar = fn.name === "COUNT" && fn.args.length > 0 && fn.args[0].type === "star";
          const values = isCountStar
            ? groupRows.map(() => 1)
            : groupRows.map(row => {
                const ctx = this.buildFullContext(stmt, row, tableSchema, tableAlias);
                if (fn.args.length > 0) {
                  return evaluate(fn.args[0], ctx);
                }
                return null;
              });
          resultRow.push(evaluateAggregate(fn.name, isCountStar || fn.args.length === 0 ? groupRows.map(() => 1) : values));
        } else if (stmt.groupBy && stmt.groupBy.some(g => this.exprEquals(g, col.expr))) {
          const ctx = this.buildFullContext(stmt, groupRows[0], tableSchema, tableAlias);
          resultRow.push(evaluate(col.expr, ctx));
        } else {
          const ctx = this.buildFullContext(stmt, groupRows[0], tableSchema, tableAlias);
          resultRow.push(evaluate(col.expr, ctx));
        }
      }

      if (stmt.having) {
        const havingCtx = this.buildHavingContext(outputColumns, columnNames, resultRow, stmt, groupRows[0], tableSchema, tableAlias);
        if (!evaluate(stmt.having, havingCtx)) continue;
      }

      resultRows.push(resultRow);
    }

    return { columns: columnNames, rows: resultRows, scanType };
  }

  private buildHavingContext(outputColumns: { expr: Expression; alias?: string }[], columnNames: string[], resultRow: any[], stmt: SelectStmt, sampleRow: Row, tableSchema: TableSchema, tableAlias: string): RowContext {
    const ctx = this.buildFullContext(stmt, sampleRow, tableSchema, tableAlias);
    for (let i = 0; i < outputColumns.length; i++) {
      ctx.set(columnNames[i], resultRow[i]);
      const col = outputColumns[i];
      if (col.expr.type === "function") {
        const fn = col.expr as { type: "function"; name: string; args: Expression[] };
        ctx.set(fn.name, resultRow[i]);
        const key = fn.name + "(" + fn.args.map(a => this.exprToName(a)).join(", ") + ")";
        ctx.set(key, resultRow[i]);
      }
    }
    return ctx;
  }

  private resolveSelectColumns(cols: SelectColumn[], tableSchema: TableSchema, tableAlias: string, stmt: SelectStmt): { expr: Expression; alias?: string }[] {
    const result: { expr: Expression; alias?: string }[] = [];
    for (const col of cols) {
      if (col.expr.type === "star") {
        const starExpr = col.expr as { type: "star"; table?: string };
        const schemas = this.getReferencedSchemas(stmt, tableSchema, tableAlias);
        if (starExpr.table) {
          const s = schemas.find(s => s.alias === starExpr.table);
          if (s) {
            for (const c of s.schema.columns) {
              result.push({ expr: { type: "column_ref", table: starExpr.table, column: c.name }, alias: `${starExpr.table}.${c.name}` });
            }
          }
        } else {
          for (const s of schemas) {
            for (const c of s.schema.columns) {
              result.push({ expr: { type: "column_ref", table: s.alias, column: c.name }, alias: `${s.alias}.${c.name}` });
            }
          }
        }
      } else {
        result.push({ expr: col.expr, alias: col.alias });
      }
    }
    return result;
  }

  private getReferencedSchemas(stmt: SelectStmt, primarySchema: TableSchema, primaryAlias: string): SchemaAlias[] {
    const schemas: SchemaAlias[] = [{ alias: primaryAlias, schema: primarySchema }];
    if (stmt.joins) {
      for (const join of stmt.joins) {
        const s = this.catalog.getTable(join.table);
        if (s) schemas.push({ alias: join.alias || join.table, schema: s });
      }
    }
    return schemas;
  }

  private buildFullContext(stmt: SelectStmt, row: Row, tableSchema: TableSchema, tableAlias: string): RowContext {
    const ctx = createRowContext(tableSchema.columns, row.values, tableAlias);
    if (stmt.joins) {
      let offset = tableSchema.columns.length;
      for (const join of stmt.joins) {
        const joinSchema = this.catalog.getTable(join.table);
        if (!joinSchema) continue;
        const joinAlias = join.alias || join.table;
        for (let i = 0; i < joinSchema.columns.length; i++) {
          const val = offset + i < row.values.length ? row.values[offset + i] : null;
          ctx.set(joinSchema.columns[i].name, val);
          ctx.set(`${joinAlias}.${joinSchema.columns[i].name}`, val);
        }
        offset += joinSchema.columns.length;
      }
    }
    return ctx;
  }

  private hasAggregates(columns: SelectColumn[]): boolean {
    for (const col of columns) {
      if (this.exprHasAggregate(col.expr)) return true;
    }
    return false;
  }

  private exprHasAggregate(expr: Expression): boolean {
    if (expr.type === "function") {
      const fn = expr as { type: "function"; name: string };
      if (["COUNT", "SUM", "AVG", "MIN", "MAX"].includes(fn.name)) return true;
    }
    if (expr.type === "binary") {
      const bin = expr as { type: "binary"; left: Expression; right: Expression };
      return this.exprHasAggregate(bin.left) || this.exprHasAggregate(bin.right);
    }
    if (expr.type === "unary") {
      return this.exprHasAggregate((expr as { type: "unary"; operand: Expression }).operand);
    }
    return false;
  }

  private applyOrderBy(rows: any[][], columnNames: string[], orderBy: OrderByItem[], stmt: SelectStmt, tableSchema: TableSchema, tableAlias: string, scanRows: ScanRow[]): any[][] {
    return rows.sort((a, b) => {
      for (const item of orderBy) {
        const colIdx = this.findColumnIndex(item.expr, columnNames);
        if (colIdx >= 0) {
          const va = a[colIdx];
          const vb = b[colIdx];
          const cmp = va < vb ? -1 : va > vb ? 1 : 0;
          if (cmp !== 0) return item.direction === "DESC" ? -cmp : cmp;
        }
      }
      return 0;
    });
  }

  private findColumnIndex(expr: Expression, columnNames: string[]): number {
    if (expr.type === "column_ref") {
      const col = expr as { type: "column_ref"; column: string };
      const idx = columnNames.indexOf(col.column);
      if (idx >= 0) return idx;
      for (let i = 0; i < columnNames.length; i++) {
        if (columnNames[i].endsWith(`.${col.column}`)) return i;
      }
    }
    if (expr.type === "function") {
      const name = this.exprToName(expr);
      return columnNames.indexOf(name);
    }
    return -1;
  }

  private exprEquals(a: Expression, b: Expression): boolean {
    if (a.type !== b.type) return false;
    if (a.type === "column_ref" && b.type === "column_ref") {
      return (a as { type: "column_ref"; column: string }).column === (b as { type: "column_ref"; column: string }).column;
    }
    return false;
  }

  private exprToName(expr: Expression): string {
    switch (expr.type) {
      case "column_ref": {
        const col = expr as { type: "column_ref"; table?: string; column: string };
        return col.table ? `${col.table}.${col.column}` : col.column;
      }
      case "literal":
        return String((expr as { type: "literal"; value: any }).value);
      case "function": {
        const fn = expr as { type: "function"; name: string; args: Expression[] };
        const args = fn.args.map(a => this.exprToName(a)).join(", ");
        return `${fn.name}(${args})`;
      }
      case "star":
        return "*";
      case "binary": {
        const bin = expr as { type: "binary"; op: string; left: Expression; right: Expression };
        return `${this.exprToName(bin.left)} ${bin.op} ${this.exprToName(bin.right)}`;
      }
      default:
        return "?";
    }
  }

  formatResult(result: QueryResult): string {
    if (result.rows.length === 0) return "0 rows returned";
    const colWidths = result.columns.map((col, i) => {
      const maxDataLen = Math.max(...result.rows.map(r => String(r[i] ?? "NULL").length));
      return Math.max(col.length, maxDataLen);
    });
    const header = result.columns.map((col, i) => col.padEnd(colWidths[i])).join(" | ");
    const separator = colWidths.map(w => "-".repeat(w)).join("-+-");
    const rows = result.rows.map(r => r.map((v, i) => String(v ?? "NULL").padEnd(colWidths[i])).join(" | "));
    const parts = [header, separator, ...rows];
    if (result.scanType) parts.push(`(${result.scanType})`);
    parts.push(`${result.rows.length} row(s) returned`);
    return parts.join("\n");
  }
}

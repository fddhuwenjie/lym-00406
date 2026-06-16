import { BPlusTree, KeyType } from "../index/bplus_tree";
import { Catalog } from "../catalog/catalog";
import { TableSchema, IndexInfo, Row, RID, QueryPlanNode } from "../catalog/types";
import { HeapTable } from "../catalog/heap_table";
import { BufferPool } from "../storage/buffer_pool";
import { SelectStmt, Expression, SelectColumn, JoinClause, OrderByItem, SubqueryExpr, InExpr, DerivedTable } from "../sql/ast";
import { evaluate, createRowContext, evaluateAggregate, RowContext } from "./evaluator";
import { QueryOptimizer } from "./optimizer";

export interface QueryResult {
  columns: string[];
  rows: any[][];
  scanType: string;
  plan?: QueryPlanNode;
  explainOutput?: string;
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
  private optimizer: QueryOptimizer;

  constructor(catalog: Catalog, bufferPool: BufferPool) {
    this.catalog = catalog;
    this.bufferPool = bufferPool;
    this.optimizer = new QueryOptimizer(catalog);
  }

  executeSelect(stmt: SelectStmt, outerCtx?: RowContext): QueryResult {
    const { plan, optimizedJoins } = this.optimizer.optimize(stmt);
    
    if (optimizedJoins) {
      stmt.joins = optimizedJoins;
    }

    if (!stmt.from) {
      const result = this.executeSelectWithoutFrom(stmt);
      result.plan = plan;
      return result;
    }

    let tableSchema: TableSchema;
    let tableAlias: string;
    let scanRows: ScanRow[];
    let scanType = "seq_scan";

    if ("derivedTable" in stmt.from) {
      const derivedResult = this.executeSelect(stmt.from.derivedTable, outerCtx);
      tableAlias = stmt.from.alias;
      tableSchema = this.createDerivedSchema(tableAlias, derivedResult.columns, derivedResult.rows);
      scanRows = this.rowsToScanRows(derivedResult.rows, tableSchema, tableAlias);
      scanType = "derived_table";
    } else {
      const schema = this.catalog.getTable(stmt.from.table);
      if (!schema) throw new Error(`Table '${stmt.from.table}' not found`);
      tableSchema = schema;
      const heapTable = this.catalog.getHeapTable(stmt.from.table);
      if (!heapTable) throw new Error(`Heap table '${stmt.from.table}' not found`);

      tableAlias = stmt.from.alias || stmt.from.table;
      const indexes = this.catalog.getIndexesForTable(stmt.from.table);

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
    }

    if (stmt.joins && stmt.joins.length > 0) {
      scanRows = this.executeJoins(scanRows, tableSchema, tableAlias, stmt.joins, outerCtx);
    }

    if (stmt.where) {
      scanRows = scanRows.filter(({ row }) => {
        const ctx = this.buildFullContext(stmt, row, tableSchema, tableAlias, outerCtx);
        return this.evaluateExpression(stmt.where!, ctx);
      });
    }

    const hasAggregate = this.hasAggregates(stmt.columns) || !!stmt.groupBy;
    if (hasAggregate) {
      const result = this.executeAggregate(stmt, scanRows, tableSchema, tableAlias, scanType, outerCtx);
      result.plan = plan;
      return result;
    }

    const outputColumns = this.resolveSelectColumns(stmt.columns, tableSchema, tableAlias, stmt);
    const rows = scanRows.map(({ row }) => {
      const ctx = this.buildFullContext(stmt, row, tableSchema, tableAlias, outerCtx);
      return outputColumns.map(col => {
        if (col.expr.type === "star") {
          return row.values;
        }
        return this.evaluateExpression(col.expr, ctx);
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

    return { columns: columnNames, rows: result, scanType, plan };
  }

  private evaluateExpression(expr: Expression, ctx: RowContext): any {
    if (expr.type === "subquery") {
      return this.executeScalarSubquery(expr as SubqueryExpr, ctx);
    }
    if (expr.type === "in") {
      return this.executeInSubquery(expr as InExpr, ctx);
    }
    if (expr.type === "binary") {
      const bin = expr as { type: "binary"; op: string; left: Expression; right: Expression };
      const leftVal = this.evaluateExpression(bin.left, ctx);
      const rightVal = this.evaluateExpression(bin.right, ctx);
      return this.evaluateBinary(bin.op, leftVal, rightVal);
    }
    if (expr.type === "unary") {
      const un = expr as { type: "unary"; op: string; operand: Expression };
      const val = this.evaluateExpression(un.operand, ctx);
      if (un.op === "NOT") return !val;
      if (un.op === "-") return -val;
      return val;
    }
    if (expr.type === "between") {
      const bt = expr as { type: "between"; expr: Expression; low: Expression; high: Expression; not?: boolean };
      const v = this.evaluateExpression(bt.expr, ctx);
      const lo = this.evaluateExpression(bt.low, ctx);
      const hi = this.evaluateExpression(bt.high, ctx);
      const result = v >= lo && v <= hi;
      return bt.not ? !result : result;
    }
    if (expr.type === "like") {
      const lk = expr as { type: "like"; expr: Expression; pattern: Expression; not?: boolean };
      const v = String(this.evaluateExpression(lk.expr, ctx));
      const pattern = String(this.evaluateExpression(lk.pattern, ctx));
      const regex = "^" + pattern.replace(/%/g, ".*").replace(/_/g, ".") + "$";
      const result = new RegExp(regex).test(v);
      return lk.not ? !result : result;
    }
    if (expr.type === "is_null") {
      const isn = expr as { type: "is_null"; expr: Expression; not?: boolean };
      const v = this.evaluateExpression(isn.expr, ctx);
      const result = v === null || v === undefined;
      return isn.not ? !result : result;
    }
    return evaluate(expr, ctx);
  }

  private evaluateBinary(op: string, left: any, right: any): any {
    if (op === "AND") {
      if (!left) return false;
      return !!right;
    }
    if (op === "OR") {
      if (left) return true;
      return !!right;
    }
    switch (op) {
      case "=": return left === right;
      case "!=": return left !== right;
      case "<": return left < right;
      case ">": return left > right;
      case "<=": return left <= right;
      case ">=": return left >= right;
      case "+": return (left ?? 0) + (right ?? 0);
      case "-": return (left ?? 0) - (right ?? 0);
      case "*": return (left ?? 0) * (right ?? 0);
      case "/": return right !== 0 ? (left ?? 0) / right : null;
      default: return null;
    }
  }

  private executeScalarSubquery(subqueryExpr: SubqueryExpr, outerCtx: RowContext): any {
    const result = this.executeSelect(subqueryExpr.subquery, outerCtx);
    if (result.rows.length === 0) return null;
    if (result.rows.length > 1) {
      throw new Error("Scalar subquery returns more than one row");
    }
    if (result.rows[0].length > 1) {
      throw new Error("Scalar subquery returns more than one column");
    }
    return result.rows[0][0];
  }

  private executeInSubquery(inExpr: InExpr, outerCtx: RowContext): any {
    const exprValue = this.evaluateExpression(inExpr.expr, outerCtx);
    
    if (inExpr.subquery) {
      const result = this.executeSelect(inExpr.subquery, outerCtx);
      const values = result.rows.map(r => r[0]);
      const found = values.includes(exprValue);
      return inExpr.not ? !found : found;
    }
    
    if (inExpr.values) {
      const values = inExpr.values.map(v => this.evaluateExpression(v, outerCtx));
      const found = values.includes(exprValue);
      return inExpr.not ? !found : found;
    }
    
    return false;
  }

  private createDerivedSchema(alias: string, columns: string[], rows: any[][]): TableSchema {
    const colDefs = columns.map(name => ({
      name,
      dataType: "TEXT" as const,
      primaryKey: false,
      notNull: false,
      unique: false,
      varcharLen: 0
    }));
    return {
      name: alias,
      columns: colDefs,
      primaryKeyColumn: undefined,
      firstPage: 0,
      pageCount: 0
    };
  }

  private rowsToScanRows(rows: any[][], schema: TableSchema, alias: string): ScanRow[] {
    return rows.map((values, idx) => ({
      row: { values },
      rid: { pageId: 0, slotId: idx },
      sourceTable: alias
    }));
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

  private executeJoins(leftRows: ScanRow[], leftSchema: TableSchema, leftAlias: string, joins: JoinClause[], outerCtx?: RowContext): ScanRow[] {
    let currentRows = leftRows;
    let currentSchemas: SchemaAlias[] = [{ alias: leftAlias, schema: leftSchema }];

    for (const join of joins) {
      let rightSchema: TableSchema;
      let rightAlias: string;
      let rightRows: { rid: RID; row: Row }[];

      if (join.derivedTable) {
        const derivedResult = this.executeSelect(join.derivedTable, outerCtx);
        rightAlias = join.alias || "derived";
        rightSchema = this.createDerivedSchema(rightAlias, derivedResult.columns, derivedResult.rows);
        rightRows = derivedResult.rows.map((values, idx) => ({
          rid: { pageId: 0, slotId: idx },
          row: { values }
        }));
      } else {
        const rschema = this.catalog.getTable(join.table!);
        if (!rschema) throw new Error(`Table '${join.table}' not found`);
        rightSchema = rschema;
        const rightHeap = this.catalog.getHeapTable(join.table!);
        if (!rightHeap) throw new Error(`Heap table '${join.table}' not found`);
        rightAlias = join.alias || join.table!;
        rightRows = rightHeap.scan();
      }

      const joinedRows: ScanRow[] = [];

      for (const left of currentRows) {
        let matched = false;
        for (const right of rightRows) {
          const ctx = this.buildJoinContext(left.row, right.row, currentSchemas, rightSchema, rightAlias, outerCtx);
          if (!join.on || this.evaluateExpression(join.on, ctx)) {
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

  private buildJoinContext(leftRow: Row, rightRow: Row, leftSchemas: SchemaAlias[], rightSchema: TableSchema, rightAlias: string, outerCtx?: RowContext): RowContext {
    const ctx: RowContext = new Map();
    
    if (outerCtx) {
      for (const [key, val] of outerCtx) {
        ctx.set(key, val);
      }
    }
    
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

  private executeAggregate(stmt: SelectStmt, scanRows: ScanRow[], tableSchema: TableSchema, tableAlias: string, scanType: string, outerCtx?: RowContext): QueryResult {
    const groups = new Map<string, Row[]>();

    if (stmt.groupBy) {
      for (const { row } of scanRows) {
        const ctx = this.buildFullContext(stmt, row, tableSchema, tableAlias, outerCtx);
        const groupKey = stmt.groupBy.map(expr => {
          const val = this.evaluateExpression(expr, ctx);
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
                const ctx = this.buildFullContext(stmt, row, tableSchema, tableAlias, outerCtx);
                if (fn.args.length > 0) {
                  return this.evaluateExpression(fn.args[0], ctx);
                }
                return null;
              });
          resultRow.push(evaluateAggregate(fn.name, isCountStar || fn.args.length === 0 ? groupRows.map(() => 1) : values));
        } else if (stmt.groupBy && stmt.groupBy.some(g => this.exprEquals(g, col.expr))) {
          const ctx = this.buildFullContext(stmt, groupRows[0], tableSchema, tableAlias, outerCtx);
          resultRow.push(this.evaluateExpression(col.expr, ctx));
        } else {
          const ctx = this.buildFullContext(stmt, groupRows[0], tableSchema, tableAlias, outerCtx);
          resultRow.push(this.evaluateExpression(col.expr, ctx));
        }
      }

      if (stmt.having) {
        const havingCtx = this.buildHavingContext(outputColumns, columnNames, resultRow, stmt, groupRows[0], tableSchema, tableAlias, outerCtx);
        if (!this.evaluateExpression(stmt.having, havingCtx)) continue;
      }

      resultRows.push(resultRow);
    }

    return { columns: columnNames, rows: resultRows, scanType };
  }

  executeExplain(stmt: SelectStmt): QueryResult {
    const { plan, optimizedJoins } = this.optimizer.optimize(stmt);
    const explainOutput = this.optimizer.formatPlan(plan);
    
    return {
      columns: ["QUERY PLAN"],
      rows: explainOutput.trim().split("\n").map(line => [line]),
      scanType: "explain",
      plan,
      explainOutput
    };
  }

  private buildHavingContext(outputColumns: { expr: Expression; alias?: string }[], columnNames: string[], resultRow: any[], stmt: SelectStmt, sampleRow: Row, tableSchema: TableSchema, tableAlias: string, outerCtx?: RowContext): RowContext {
    const ctx = this.buildFullContext(stmt, sampleRow, tableSchema, tableAlias, outerCtx);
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

  private getReferencedSchemas(stmt: SelectStmt, primarySchema: TableSchema, primaryAlias: string, outerCtx?: RowContext): SchemaAlias[] {
    const schemas: SchemaAlias[] = [{ alias: primaryAlias, schema: primarySchema }];
    if (stmt.joins) {
      for (const join of stmt.joins) {
        if (join.derivedTable && join.alias) {
          const derivedResult = this.executeSelect(join.derivedTable, outerCtx);
          const derivedSchema = this.createDerivedSchema(join.alias, derivedResult.columns, derivedResult.rows);
          schemas.push({ alias: join.alias, schema: derivedSchema });
        } else if (join.table) {
          const s = this.catalog.getTable(join.table);
          if (s) {
            const alias = join.alias || join.table;
            schemas.push({ alias, schema: s });
          }
        }
      }
    }
    return schemas;
  }

  private buildFullContext(stmt: SelectStmt, row: Row, tableSchema: TableSchema, tableAlias: string, outerCtx?: RowContext): RowContext {
    const ctx = createRowContext(tableSchema.columns, row.values, tableAlias);
    
    if (outerCtx) {
      for (const [key, val] of outerCtx) {
        if (!ctx.has(key)) {
          ctx.set(key, val);
        }
      }
    }
    
    if (stmt.joins) {
      let offset = tableSchema.columns.length;
      for (const join of stmt.joins) {
        let joinSchema: TableSchema | undefined;
        let joinAlias: string;
        
        if (join.derivedTable && join.alias) {
          const derivedResult = this.executeSelect(join.derivedTable, outerCtx);
          joinSchema = this.createDerivedSchema(join.alias, derivedResult.columns, derivedResult.rows);
          joinAlias = join.alias;
        } else if (join.table) {
          joinSchema = this.catalog.getTable(join.table);
          joinAlias = join.alias || join.table;
        } else {
          continue;
        }
        
        if (!joinSchema) continue;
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

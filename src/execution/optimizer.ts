import { Catalog } from "../catalog/catalog";
import { SelectStmt, Expression, JoinClause, BinaryExpr, ColumnRef, LiteralValue } from "../sql/ast";
import { QueryPlanNode, PlanNodeType } from "../catalog/types";

interface TableWithStats {
  tableName: string;
  alias: string;
  rowCount: number;
  estimatedRows: number;
  selectivity: number;
}

export class QueryOptimizer {
  private catalog: Catalog;

  constructor(catalog: Catalog) {
    this.catalog = catalog;
  }

  optimize(stmt: SelectStmt): { plan: QueryPlanNode; optimizedJoins?: JoinClause[] } {
    const plan = this.buildPlanTree(stmt);
    
    if (stmt.joins && stmt.joins.length > 0) {
      const optimizedJoins = this.optimizeJoinOrder(stmt);
      return { plan, optimizedJoins };
    }
    
    return { plan };
  }

  private buildPlanTree(stmt: SelectStmt): QueryPlanNode {
    let currentNode: QueryPlanNode;

    if (stmt.from) {
      if ("derivedTable" in stmt.from) {
        const subqueryPlan = this.buildPlanTree(stmt.from.derivedTable);
        currentNode = {
          type: "derived_table",
          estimatedRows: subqueryPlan.estimatedRows,
          children: [subqueryPlan]
        };
      } else {
        const tableName = stmt.from.table;
        const tableAlias = stmt.from.alias || tableName;
        const stats = this.catalog.getTableStats(tableName);
        const estimatedRows = stats?.rowCount || 1000;
        
        let scanType: PlanNodeType = "seq_scan";
        let indexName: string | undefined;
        
        if (stmt.where) {
          const indexMatch = this.findIndexForWhere(tableName, stmt.where);
          if (indexMatch) {
            scanType = "index_scan";
            indexName = indexMatch;
          }
        }
        
        currentNode = {
          type: scanType,
          tableName: tableAlias,
          indexName,
          estimatedRows: this.estimateFilteredRows(tableName, stmt.where, estimatedRows),
          children: []
        };
      }
    } else {
      currentNode = {
        type: "result",
        estimatedRows: 1,
        children: []
      };
    }

    if (stmt.joins) {
      for (const join of stmt.joins) {
        let joinChild: QueryPlanNode;
        if (join.derivedTable) {
          joinChild = this.buildPlanTree(join.derivedTable);
        } else {
          const tableName = join.table!;
          const tableAlias = join.alias || tableName;
          const stats = this.catalog.getTableStats(tableName);
          const estimatedRows = stats?.rowCount || 1000;
          
          let scanType: PlanNodeType = "seq_scan";
          let indexName: string | undefined;
          
          if (join.on) {
            const indexMatch = this.findIndexForWhere(tableName, join.on);
            if (indexMatch) {
              scanType = "index_scan";
              indexName = indexMatch;
            }
          }
          
          joinChild = {
            type: scanType,
            tableName: tableAlias,
            indexName,
            estimatedRows: this.estimateFilteredRows(tableName, join.on, estimatedRows),
            children: []
          };
        }

        currentNode = {
          type: "nested_loop_join",
          joinType: join.type,
          joinCondition: this.exprToString(join.on),
          estimatedRows: currentNode.estimatedRows * joinChild.estimatedRows,
          children: [currentNode, joinChild]
        };
      }
    }

    if (stmt.where) {
      currentNode = {
        type: "filter",
        condition: this.exprToString(stmt.where),
        estimatedRows: this.estimateFilteredRows("", stmt.where, currentNode.estimatedRows),
        children: [currentNode]
      };
    }

    if (stmt.groupBy || this.hasAggregates(stmt)) {
      currentNode = {
        type: "aggregate",
        estimatedRows: Math.ceil(currentNode.estimatedRows * 0.1),
        children: [currentNode]
      };
    }

    if (stmt.orderBy) {
      currentNode = {
        type: "sort",
        estimatedRows: currentNode.estimatedRows,
        children: [currentNode]
      };
    }

    if (stmt.limit !== undefined) {
      currentNode = {
        type: "limit",
        estimatedRows: Math.min(stmt.limit, currentNode.estimatedRows),
        children: [currentNode]
      };
    }

    return currentNode;
  }

  private findIndexForWhere(tableName: string, expr: Expression): string | null {
    const indexes = this.catalog.getIndexesForTable(tableName);
    if (indexes.length === 0) return null;

    if (expr.type === "binary") {
      const bin = expr as BinaryExpr;
      if (bin.op === "AND") {
        const left = this.findIndexForWhere(tableName, bin.left);
        if (left) return left;
        return this.findIndexForWhere(tableName, bin.right);
      }
      if (["=", "<", ">", "<=", ">="].includes(bin.op)) {
        const colName = this.extractColumnName(bin.left);
        if (colName) {
          const index = indexes.find(idx => idx.columns.includes(colName));
          if (index) return index.name;
        }
      }
    }
    return null;
  }

  private extractColumnName(expr: Expression): string | null {
    if (expr.type === "column_ref") {
      return (expr as ColumnRef).column;
    }
    return null;
  }

  private estimateFilteredRows(tableName: string, where: Expression | undefined, totalRows: number): number {
    if (!where) return totalRows;
    
    const selectivity = this.estimateSelectivity(tableName, where);
    return Math.max(1, Math.ceil(totalRows * selectivity));
  }

  private estimateSelectivity(tableName: string, expr: Expression): number {
    if (expr.type === "binary") {
      const bin = expr as BinaryExpr;
      if (bin.op === "AND") {
        const sel1 = this.estimateSelectivity(tableName, bin.left);
        const sel2 = this.estimateSelectivity(tableName, bin.right);
        return sel1 * sel2;
      }
      if (bin.op === "OR") {
        const sel1 = this.estimateSelectivity(tableName, bin.left);
        const sel2 = this.estimateSelectivity(tableName, bin.right);
        return sel1 + sel2 - sel1 * sel2;
      }
      if (bin.op === "=") {
        const colName = this.extractColumnName(bin.left);
        if (colName && tableName) {
          const colStats = this.catalog.getColumnStats(tableName, colName);
          if (colStats && colStats.ndv > 0) {
            return 1 / colStats.ndv;
          }
        }
        return 0.1;
      }
      if (["<", ">", "<=", ">="].includes(bin.op)) {
        return 0.33;
      }
    }
    if (expr.type === "in") {
      return 0.1;
    }
    if (expr.type === "like") {
      return 0.1;
    }
    return 0.5;
  }

  private optimizeJoinOrder(stmt: SelectStmt): JoinClause[] {
    if (!stmt.from || !stmt.joins || stmt.joins.length < 2) {
      return stmt.joins || [];
    }

    const tables: TableWithStats[] = [];

    if ("table" in stmt.from) {
      const tableName = stmt.from.table;
      const alias = stmt.from.alias || tableName;
      const stats = this.catalog.getTableStats(tableName);
      const rowCount = stats?.rowCount || 1000;
      const filteredRows = this.estimateFilteredRows(tableName, stmt.where, rowCount);
      tables.push({
        tableName,
        alias,
        rowCount,
        estimatedRows: filteredRows,
        selectivity: filteredRows / rowCount
      });
    }

    for (const join of stmt.joins) {
      if (join.table) {
        const tableName = join.table;
        const alias = join.alias || tableName;
        const stats = this.catalog.getTableStats(tableName);
        const rowCount = stats?.rowCount || 1000;
        const filteredRows = this.estimateFilteredRows(tableName, join.on, rowCount);
        tables.push({
          tableName,
          alias,
          rowCount,
          estimatedRows: filteredRows,
          selectivity: filteredRows / rowCount
        });
      }
    }

    tables.sort((a, b) => a.estimatedRows - b.estimatedRows);

    const originalJoins = [...stmt.joins];
    const newJoins: JoinClause[] = [];

    for (let i = 1; i < tables.length; i++) {
      const table = tables[i];
      const originalJoin = originalJoins.find(j => 
        (j.table === table.tableName || j.alias === table.alias)
      );
      if (originalJoin) {
        newJoins.push(originalJoin);
      } else {
        const matchedJoin = originalJoins.find(j => !newJoins.includes(j));
        if (matchedJoin) {
          newJoins.push(matchedJoin);
        }
      }
    }

    return newJoins;
  }

  private hasAggregates(stmt: SelectStmt): boolean {
    for (const col of stmt.columns) {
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

  private exprToString(expr?: Expression): string {
    if (!expr) return "";
    switch (expr.type) {
      case "column_ref": {
        const col = expr as ColumnRef;
        return col.table ? `${col.table}.${col.column}` : col.column;
      }
      case "literal": {
        const lit = expr as LiteralValue;
        return String(lit.value);
      }
      case "binary": {
        const bin = expr as BinaryExpr;
        return `${this.exprToString(bin.left)} ${bin.op} ${this.exprToString(bin.right)}`;
      }
      case "subquery":
        return "(SELECT ...)";
      default:
        return expr.type;
    }
  }

  formatPlan(plan: QueryPlanNode, indent: number = 0): string {
    const prefix = "  ".repeat(indent);
    let result = "";
    
    const nodeDesc = this.getNodeDescription(plan);
    result += `${prefix}${nodeDesc}\n`;
    
    for (const child of plan.children) {
      result += this.formatPlan(child, indent + 1);
    }
    
    return result;
  }

  private getNodeDescription(node: QueryPlanNode): string {
    const estRows = `(rows=${node.estimatedRows})`;
    switch (node.type) {
      case "seq_scan":
        return `Seq Scan on ${node.tableName} ${estRows}`;
      case "index_scan":
        return `Index Scan using ${node.indexName} on ${node.tableName} ${estRows}`;
      case "nested_loop_join":
        return `Nested Loop ${node.joinType} Join ${estRows}`;
      case "hash_join":
        return `Hash Join ${node.joinType} Join ${estRows}`;
      case "filter":
        return `Filter: ${node.condition} ${estRows}`;
      case "aggregate":
        return `Aggregate ${estRows}`;
      case "sort":
        return `Sort ${estRows}`;
      case "limit":
        return `Limit ${estRows}`;
      case "derived_table":
        return `Derived Table ${estRows}`;
      case "subquery":
        return `Subquery ${estRows}`;
      case "result":
        return `Result ${estRows}`;
      default:
        return `${node.type} ${estRows}`;
    }
  }
}

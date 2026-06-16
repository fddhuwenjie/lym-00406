import { Catalog } from "../catalog/catalog";
import { QueryPlanNode } from "../catalog/types";
import { BufferPool } from "../storage/buffer_pool";
import { SelectStmt } from "../sql/ast";
import { RowContext } from "./evaluator";
export interface QueryResult {
    columns: string[];
    rows: any[][];
    scanType: string;
    plan?: QueryPlanNode;
    explainOutput?: string;
}
export declare class Executor {
    private catalog;
    private bufferPool;
    private optimizer;
    constructor(catalog: Catalog, bufferPool: BufferPool);
    executeSelect(stmt: SelectStmt, outerCtx?: RowContext): QueryResult;
    private evaluateExpression;
    private evaluateBinary;
    private executeScalarSubquery;
    private executeInSubquery;
    private createDerivedSchema;
    private rowsToScanRows;
    private executeSelectWithoutFrom;
    private tryIndexScan;
    private findIndexForWhere;
    private extractColumnName;
    private extractLiteralValue;
    private executeJoins;
    private buildJoinContext;
    private mergeRows;
    private mergeRowsWithNull;
    private executeAggregate;
    executeExplain(stmt: SelectStmt): QueryResult;
    private buildHavingContext;
    private resolveSelectColumns;
    private getReferencedSchemas;
    private buildFullContext;
    private hasAggregates;
    private exprHasAggregate;
    private applyOrderBy;
    private findColumnIndex;
    private exprEquals;
    private exprToName;
    formatResult(result: QueryResult): string;
}

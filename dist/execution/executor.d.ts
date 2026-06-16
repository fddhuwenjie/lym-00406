import { Catalog } from "../catalog/catalog";
import { BufferPool } from "../storage/buffer_pool";
import { SelectStmt } from "../sql/ast";
export interface QueryResult {
    columns: string[];
    rows: any[][];
    scanType: string;
}
export declare class Executor {
    private catalog;
    private bufferPool;
    constructor(catalog: Catalog, bufferPool: BufferPool);
    executeSelect(stmt: SelectStmt): QueryResult;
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

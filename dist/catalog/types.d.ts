import { DataType } from "../sql/ast";
export { DataType };
export interface ColumnDef {
    name: string;
    dataType: DataType;
    primaryKey: boolean;
    notNull: boolean;
    unique: boolean;
    varcharLen: number;
}
export interface TableSchema {
    name: string;
    columns: ColumnDef[];
    primaryKeyColumn?: string;
    firstPage: number;
    pageCount: number;
}
export interface IndexInfo {
    name: string;
    tableName: string;
    columns: string[];
    unique: boolean;
    rootPage: number;
}
export interface ColumnStats {
    ndv: number;
    nullCount: number;
    minValue?: any;
    maxValue?: any;
}
export interface TableStats {
    rowCount: number;
    columnStats: Map<string, ColumnStats>;
}
export type PlanNodeType = "seq_scan" | "index_scan" | "nested_loop_join" | "hash_join" | "filter" | "aggregate" | "sort" | "limit" | "derived_table" | "subquery" | "result";
export interface QueryPlanNode {
    type: PlanNodeType;
    tableName?: string;
    indexName?: string;
    estimatedRows: number;
    condition?: string;
    joinType?: string;
    joinCondition?: string;
    children: QueryPlanNode[];
}
export interface RID {
    pageId: number;
    slotId: number;
}
export interface Row {
    values: any[];
}
export declare function serializeRow(row: Row, columns: ColumnDef[]): Buffer;
export declare function deserializeRow(data: Buffer, offset: number, columns: ColumnDef[]): {
    row: Row;
    bytesRead: number;
};

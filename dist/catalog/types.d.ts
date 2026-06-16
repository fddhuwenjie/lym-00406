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

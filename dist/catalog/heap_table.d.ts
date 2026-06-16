import { BufferPool } from "../storage/buffer_pool";
import { TableSchema, Row, RID } from "./types";
export declare class HeapTable {
    schema: TableSchema;
    private bufferPool;
    private firstPageId;
    constructor(schema: TableSchema, bufferPool: BufferPool);
    init(): void;
    getFirstPageId(): number;
    insert(row: Row): RID;
    delete(rid: RID): Row | null;
    update(rid: RID, row: Row): boolean;
    getRow(rid: RID): Row | null;
    scan(): {
        rid: RID;
        row: Row;
    }[];
    private getRowFromPage;
    private insertIntoPage;
    private getFreeSpace;
    private appendPageToList;
}

import { BufferPool } from "../storage/buffer_pool";
import { TableSchema, ColumnDef, IndexInfo } from "./types";
import { HeapTable } from "./heap_table";
export declare class Catalog {
    private tables;
    private indexes;
    private heapTables;
    private bufferPool;
    private metaPageId;
    constructor(bufferPool: BufferPool);
    load(): void;
    save(): void;
    createTable(name: string, columns: ColumnDef[]): TableSchema;
    dropTable(name: string): boolean;
    getTable(name: string): TableSchema | undefined;
    getHeapTable(name: string): HeapTable | undefined;
    addIndex(info: IndexInfo): void;
    getIndex(name: string): IndexInfo | undefined;
    getIndexesForTable(tableName: string): IndexInfo[];
    getAllIndexes(): IndexInfo[];
    getTableNames(): string[];
}

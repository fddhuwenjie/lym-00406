import { BufferPool } from "../storage/buffer_pool";
import { TableSchema, ColumnDef, IndexInfo, TableStats, ColumnStats, Row } from "./types";
import { HeapTable } from "./heap_table";
export declare class Catalog {
    private tables;
    private indexes;
    private heapTables;
    private stats;
    private bufferPool;
    private metaPageId;
    constructor(bufferPool: BufferPool);
    load(): void;
    save(): void;
    createTable(name: string, columns: ColumnDef[]): TableSchema;
    updateStatsOnInsert(tableName: string, row: Row): void;
    private columnDistinctValues;
    private getColumnDistinctValues;
    getTableStats(tableName: string): TableStats | undefined;
    getColumnStats(tableName: string, columnName: string): ColumnStats | undefined;
    dropTable(name: string): boolean;
    getTable(name: string): TableSchema | undefined;
    getHeapTable(name: string): HeapTable | undefined;
    addIndex(info: IndexInfo): void;
    getIndex(name: string): IndexInfo | undefined;
    getIndexesForTable(tableName: string): IndexInfo[];
    getAllIndexes(): IndexInfo[];
    getTableNames(): string[];
}

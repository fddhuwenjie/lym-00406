import { BufferPool } from "./buffer_pool";
export declare enum WALRecordType {
    BEGIN = 1,
    INSERT = 2,
    DELETE = 3,
    UPDATE = 4,
    COMMIT = 5,
    ROLLBACK = 6,
    CHECKPOINT = 7
}
export interface WALRecord {
    txnId: number;
    type: WALRecordType;
    tableName?: string;
    rid?: {
        pageId: number;
        slotId: number;
    };
    beforeRow?: any[];
    afterRow?: any[];
}
export declare class WAL {
    private bufferPool;
    private logPageId;
    private logOffset;
    private currentLogPage;
    constructor(bufferPool: BufferPool);
    init(): void;
    append(record: WALRecord): void;
    flush(): void;
    getLogRecords(txnId: number): WALRecord[];
    private serializeRowValues;
    private deserializeRowValues;
}

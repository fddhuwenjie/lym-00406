import { QueryResult } from "./execution/executor";
export declare class Database {
    private diskManager;
    private bufferPool;
    private wal;
    private catalog;
    private executor;
    private activeTxn;
    private nextTxnId;
    constructor(filename: string);
    execute(sql: string): string | QueryResult;
    private executeStatement;
    private executeExplain;
    private executeCreateTable;
    private executeDropTable;
    private executeCreateIndex;
    private makeCompositeKey;
    private executeInsert;
    private resolveInsertValues;
    private castValue;
    private executeSelect;
    private executeUpdate;
    private executeDelete;
    private executeBegin;
    private executeCommit;
    private executeRollback;
    private getCurrentTxn;
    close(): void;
}

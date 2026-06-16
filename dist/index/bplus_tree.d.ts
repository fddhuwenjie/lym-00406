import { BufferPool } from "../storage/buffer_pool";
import { RID } from "../catalog/types";
export type KeyType = number | string;
export declare class BPlusTree {
    private bufferPool;
    private rootPageId;
    private unique;
    constructor(rootPageId: number, bufferPool: BufferPool, unique?: boolean);
    init(): void;
    getRootPageId(): number;
    insert(key: KeyType, rid: RID): boolean;
    search(key: KeyType): RID[];
    rangeSearch(low: KeyType | null, high: KeyType | null): {
        key: KeyType;
        rid: RID;
    }[];
    delete(key: KeyType, rid?: RID): boolean;
    getAll(): {
        key: KeyType;
        rid: RID;
    }[];
    private readLeafEntries;
    private writeLeafEntries;
    private readInternalEntries;
    private writeInternalNode;
    private insertRecursive;
    private searchRecursive;
    private rangeSearchRecursive;
    private deleteRecursive;
    private findLeftmostLeaf;
}

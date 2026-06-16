import { Page } from "./page";
import { DiskManager } from "./disk_manager";
export declare class BufferPool {
    private pages;
    private diskManager;
    private capacity;
    private accessOrder;
    constructor(diskManager: DiskManager, capacity?: number);
    fetchPage(pageNumber: number): Page;
    newPage(): Page;
    unpinPage(pageNumber: number, isDirty?: boolean): void;
    flushPage(pageNumber: number): void;
    flushAllPages(): void;
    private evictIfNeeded;
    private updateAccessOrder;
    close(): void;
    getDiskManager(): DiskManager;
}

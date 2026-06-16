import { Page } from "./page";
export declare class DiskManager {
    private fd;
    private nextPageNumber;
    constructor(filename: string);
    allocatePage(): number;
    readPage(pageNumber: number): Page;
    writePage(page: Page): void;
    close(): void;
    getPageCount(): number;
}

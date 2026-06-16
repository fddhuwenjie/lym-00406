"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.BufferPool = void 0;
const page_1 = require("./page");
class BufferPool {
    constructor(diskManager, capacity = 1024) {
        this.pages = new Map();
        this.accessOrder = [];
        this.diskManager = diskManager;
        this.capacity = capacity;
    }
    fetchPage(pageNumber) {
        if (this.pages.has(pageNumber)) {
            const page = this.pages.get(pageNumber);
            page.pinCount++;
            this.updateAccessOrder(pageNumber);
            return page;
        }
        this.evictIfNeeded();
        const page = this.diskManager.readPage(pageNumber);
        page.pinCount = 1;
        this.pages.set(pageNumber, page);
        this.accessOrder.push(pageNumber);
        return page;
    }
    newPage() {
        this.evictIfNeeded();
        const pageNum = this.diskManager.allocatePage();
        const page = new page_1.Page(pageNum);
        page.pinCount = 1;
        page.isDirty = true;
        this.pages.set(pageNum, page);
        this.accessOrder.push(pageNum);
        return page;
    }
    unpinPage(pageNumber, isDirty = false) {
        const page = this.pages.get(pageNumber);
        if (page) {
            if (isDirty)
                page.isDirty = true;
            if (page.pinCount > 0)
                page.pinCount--;
        }
    }
    flushPage(pageNumber) {
        const page = this.pages.get(pageNumber);
        if (page && page.isDirty) {
            this.diskManager.writePage(page);
        }
    }
    flushAllPages() {
        for (const [_, page] of this.pages) {
            if (page.isDirty) {
                this.diskManager.writePage(page);
            }
        }
    }
    evictIfNeeded() {
        if (this.pages.size < this.capacity)
            return;
        for (const pageNum of this.accessOrder) {
            const page = this.pages.get(pageNum);
            if (page && page.pinCount === 0) {
                if (page.isDirty) {
                    this.diskManager.writePage(page);
                }
                this.pages.delete(pageNum);
                this.accessOrder = this.accessOrder.filter((n) => n !== pageNum);
                return;
            }
        }
    }
    updateAccessOrder(pageNumber) {
        this.accessOrder = this.accessOrder.filter((n) => n !== pageNumber);
        this.accessOrder.push(pageNumber);
    }
    close() {
        this.flushAllPages();
        this.pages.clear();
        this.diskManager.close();
    }
    getDiskManager() {
        return this.diskManager;
    }
}
exports.BufferPool = BufferPool;
//# sourceMappingURL=buffer_pool.js.map
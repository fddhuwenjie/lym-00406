import { Page } from "./page";
import { DiskManager } from "./disk_manager";

export class BufferPool {
  private pages: Map<number, Page> = new Map();
  private diskManager: DiskManager;
  private capacity: number;
  private accessOrder: number[] = [];

  constructor(diskManager: DiskManager, capacity: number = 1024) {
    this.diskManager = diskManager;
    this.capacity = capacity;
  }

  fetchPage(pageNumber: number): Page {
    if (this.pages.has(pageNumber)) {
      const page = this.pages.get(pageNumber)!;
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

  newPage(): Page {
    this.evictIfNeeded();
    const pageNum = this.diskManager.allocatePage();
    const page = new Page(pageNum);
    page.pinCount = 1;
    page.isDirty = true;
    this.pages.set(pageNum, page);
    this.accessOrder.push(pageNum);
    return page;
  }

  unpinPage(pageNumber: number, isDirty: boolean = false): void {
    const page = this.pages.get(pageNumber);
    if (page) {
      if (isDirty) page.isDirty = true;
      if (page.pinCount > 0) page.pinCount--;
    }
  }

  flushPage(pageNumber: number): void {
    const page = this.pages.get(pageNumber);
    if (page && page.isDirty) {
      this.diskManager.writePage(page);
    }
  }

  flushAllPages(): void {
    for (const [_, page] of this.pages) {
      if (page.isDirty) {
        this.diskManager.writePage(page);
      }
    }
  }

  private evictIfNeeded(): void {
    if (this.pages.size < this.capacity) return;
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

  private updateAccessOrder(pageNumber: number): void {
    this.accessOrder = this.accessOrder.filter((n) => n !== pageNumber);
    this.accessOrder.push(pageNumber);
  }

  close(): void {
    this.flushAllPages();
    this.pages.clear();
    this.diskManager.close();
  }

  getDiskManager(): DiskManager {
    return this.diskManager;
  }
}

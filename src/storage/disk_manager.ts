import * as fs from "fs";
import { Page, PAGE_SIZE } from "./page";

export class DiskManager {
  private fd: number;
  private nextPageNumber: number = 0;

  constructor(filename: string) {
    const exists = fs.existsSync(filename);
    if (exists) {
      const stat = fs.statSync(filename);
      this.nextPageNumber = Math.floor(stat.size / PAGE_SIZE);
    }
    this.fd = fs.openSync(filename, exists ? "r+" : "w+");
    if (!exists) {
      const metaPage = Buffer.alloc(PAGE_SIZE);
      metaPage.writeUInt32BE(0, 1);
      fs.writeSync(this.fd, metaPage, 0, PAGE_SIZE, 0);
      this.nextPageNumber = 1;
    }
  }

  allocatePage(): number {
    const pageNum = this.nextPageNumber;
    this.nextPageNumber++;
    const empty = Buffer.alloc(PAGE_SIZE);
    fs.writeSync(this.fd, empty, 0, PAGE_SIZE, pageNum * PAGE_SIZE);
    return pageNum;
  }

  readPage(pageNumber: number): Page {
    const page = new Page(pageNumber);
    fs.readSync(this.fd, page.data, 0, PAGE_SIZE, pageNumber * PAGE_SIZE);
    return page;
  }

  writePage(page: Page): void {
    fs.writeSync(this.fd, page.data, 0, PAGE_SIZE, page.pageNumber * PAGE_SIZE);
    page.isDirty = false;
  }

  close(): void {
    fs.closeSync(this.fd);
  }

  getPageCount(): number {
    return this.nextPageNumber;
  }
}

import { BufferPool } from "../storage/buffer_pool";
import { Page, PageType, PAGE_SIZE } from "../storage/page";
import { ColumnDef, TableSchema, Row, RID, serializeRow, deserializeRow } from "./types";

const HEAP_HEADER_SIZE = 12;
const SLOT_SIZE = 4;

export class HeapTable {
  schema: TableSchema;
  private bufferPool: BufferPool;
  private firstPageId: number;

  constructor(schema: TableSchema, bufferPool: BufferPool) {
    this.schema = schema;
    this.bufferPool = bufferPool;
    this.firstPageId = schema.firstPage;
  }

  init(): void {
    if (this.firstPageId < 0) {
      const page = this.bufferPool.newPage();
      page.setType(PageType.HEAP_DATA);
      page.writeUint16(4, 0);
      page.writeUint16(6, PAGE_SIZE);
      page.writeUint32(8, 0xFFFFFFFF);
      this.firstPageId = page.pageNumber;
      this.schema.firstPage = page.pageNumber;
      this.schema.pageCount = 1;
      this.bufferPool.unpinPage(page.pageNumber, true);
    }
  }

  getFirstPageId(): number {
    return this.firstPageId;
  }

  insert(row: Row): RID {
    const data = serializeRow(row, this.schema.columns);
    let pageId = this.firstPageId;
    while (pageId !== 0xFFFFFFFF) {
      const page = this.bufferPool.fetchPage(pageId);
      const freeSpace = this.getFreeSpace(page);
      if (freeSpace >= data.length + SLOT_SIZE) {
        const rid = this.insertIntoPage(page, data);
        this.bufferPool.unpinPage(page.pageNumber, true);
        return rid;
      }
      const nextPage = page.readUint32(8);
      this.bufferPool.unpinPage(page.pageNumber, false);
      pageId = nextPage;
    }
    const newPage = this.bufferPool.newPage();
    newPage.setType(PageType.HEAP_DATA);
    newPage.writeUint16(4, 0);
    newPage.writeUint16(6, PAGE_SIZE);
    newPage.writeUint32(8, 0xFFFFFFFF);
    this.appendPageToList(newPage.pageNumber);
    const rid = this.insertIntoPage(newPage, data);
    this.bufferPool.unpinPage(newPage.pageNumber, true);
    this.schema.pageCount++;
    return rid;
  }

  delete(rid: RID): Row | null {
    const page = this.bufferPool.fetchPage(rid.pageId);
    const slotCount = page.readUint16(4);
    if (rid.slotId >= slotCount) {
      this.bufferPool.unpinPage(rid.pageId, false);
      return null;
    }
    const slotOffset = HEAP_HEADER_SIZE + rid.slotId * SLOT_SIZE;
    const recordOffset = page.readUint16(slotOffset);
    const recordLength = page.readUint16(slotOffset + 2);
    page.writeUint16(slotOffset, 0);
    page.writeUint16(slotOffset + 2, 0);
    const recordData = page.readBytes(recordOffset, recordLength);
    this.bufferPool.unpinPage(rid.pageId, true);
    return deserializeRow(recordData, 0, this.schema.columns).row;
  }

  update(rid: RID, row: Row): boolean {
    const data = serializeRow(row, this.schema.columns);
    const page = this.bufferPool.fetchPage(rid.pageId);
    const slotCount = page.readUint16(4);
    if (rid.slotId >= slotCount) {
      this.bufferPool.unpinPage(rid.pageId, false);
      return false;
    }
    const slotOffset = HEAP_HEADER_SIZE + rid.slotId * SLOT_SIZE;
    const recordOffset = page.readUint16(slotOffset);
    const recordLength = page.readUint16(slotOffset + 2);
    if (recordOffset === 0 && recordLength === 0) {
      this.bufferPool.unpinPage(rid.pageId, false);
      return false;
    }
    if (data.length <= recordLength) {
      page.writeBytes(recordOffset, data, data.length);
      page.writeUint16(slotOffset + 2, data.length);
      this.bufferPool.unpinPage(rid.pageId, true);
      return true;
    }
    page.writeUint16(slotOffset, 0);
    page.writeUint16(slotOffset + 2, 0);
    this.bufferPool.unpinPage(rid.pageId, true);
    const newRid = this.insert(row);
    return true;
  }

  getRow(rid: RID): Row | null {
    const page = this.bufferPool.fetchPage(rid.pageId);
    const row = this.getRowFromPage(page, rid.slotId);
    this.bufferPool.unpinPage(rid.pageId, false);
    return row;
  }

  scan(): { rid: RID; row: Row }[] {
    const results: { rid: RID; row: Row }[] = [];
    let pageId = this.firstPageId;
    while (pageId !== 0xFFFFFFFF) {
      const page = this.bufferPool.fetchPage(pageId);
      const slotCount = page.readUint16(4);
      for (let slotId = 0; slotId < slotCount; slotId++) {
        const row = this.getRowFromPage(page, slotId);
        if (row !== null) {
          results.push({ rid: { pageId, slotId }, row });
        }
      }
      const nextPage = page.readUint32(8);
      this.bufferPool.unpinPage(page.pageNumber, false);
      pageId = nextPage;
    }
    return results;
  }

  private getRowFromPage(page: Page, slotId: number): Row | null {
    const slotCount = page.readUint16(4);
    if (slotId >= slotCount) return null;
    const slotOffset = HEAP_HEADER_SIZE + slotId * SLOT_SIZE;
    const recordOffset = page.readUint16(slotOffset);
    const recordLength = page.readUint16(slotOffset + 2);
    if (recordOffset === 0 && recordLength === 0) return null;
    const recordData = page.readBytes(recordOffset, recordLength);
    return deserializeRow(recordData, 0, this.schema.columns).row;
  }

  private insertIntoPage(page: Page, data: Buffer): RID {
    const slotCount = page.readUint16(4);
    const freeSpaceEnd = page.readUint16(6);
    const newFreeSpaceEnd = freeSpaceEnd - data.length;
    const slotDirectoryStart = HEAP_HEADER_SIZE + slotCount * SLOT_SIZE;
    if (newFreeSpaceEnd < slotDirectoryStart + SLOT_SIZE) {
      throw new Error("Not enough space in page");
    }
    page.writeBytes(newFreeSpaceEnd, data, data.length);
    const newSlotOffset = slotDirectoryStart;
    page.writeUint16(newSlotOffset, newFreeSpaceEnd);
    page.writeUint16(newSlotOffset + 2, data.length);
    page.writeUint16(4, slotCount + 1);
    page.writeUint16(6, newFreeSpaceEnd);
    return { pageId: page.pageNumber, slotId: slotCount };
  }

  private getFreeSpace(page: Page): number {
    const slotCount = page.readUint16(4);
    const freeSpaceEnd = page.readUint16(6);
    const slotDirectoryEnd = HEAP_HEADER_SIZE + slotCount * SLOT_SIZE;
    return freeSpaceEnd - slotDirectoryEnd - SLOT_SIZE;
  }

  private appendPageToList(newPageId: number): void {
    let pageId = this.firstPageId;
    while (true) {
      const page = this.bufferPool.fetchPage(pageId);
      const nextPage = page.readUint32(8);
      if (nextPage === 0xFFFFFFFF) {
        page.writeUint32(8, newPageId);
        this.bufferPool.unpinPage(page.pageNumber, true);
        return;
      }
      this.bufferPool.unpinPage(page.pageNumber, false);
      pageId = nextPage;
    }
  }
}

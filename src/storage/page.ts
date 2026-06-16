export const PAGE_SIZE = 4096;

export enum PageType {
  META = 0,
  HEAP_DATA = 1,
  INDEX_INTERNAL = 2,
  INDEX_LEAF = 3,
  WAL_LOG = 4,
  FREE = 255,
}

export class Page {
  data: Buffer;
  pageNumber: number;
  isDirty: boolean;
  pinCount: number;

  constructor(pageNumber: number = -1) {
    this.data = Buffer.alloc(PAGE_SIZE);
    this.pageNumber = pageNumber;
    this.isDirty = false;
    this.pinCount = 0;
  }

  getType(): PageType {
    return this.data.readUInt8(0);
  }

  setType(type: PageType): void {
    this.data.writeUInt8(type, 0);
    this.isDirty = true;
  }

  writeUint8(offset: number, value: number): void {
    this.data.writeUInt8(value, offset);
    this.isDirty = true;
  }

  readUint8(offset: number): number {
    return this.data.readUInt8(offset);
  }

  writeUint16(offset: number, value: number): void {
    this.data.writeUInt16BE(value, offset);
    this.isDirty = true;
  }

  readUint16(offset: number): number {
    return this.data.readUInt16BE(offset);
  }

  writeUint32(offset: number, value: number): void {
    this.data.writeUInt32BE(value, offset);
    this.isDirty = true;
  }

  readUint32(offset: number): number {
    return this.data.readUInt32BE(offset);
  }

  writeFloat64(offset: number, value: number): void {
    this.data.writeDoubleBE(value, offset);
    this.isDirty = true;
  }

  readFloat64(offset: number): number {
    return this.data.readDoubleBE(offset);
  }

  writeBytes(offset: number, src: Buffer, length?: number): void {
    src.copy(this.data, offset, 0, length ?? src.length);
    this.isDirty = true;
  }

  readBytes(offset: number, length: number): Buffer {
    return Buffer.from(this.data.subarray(offset, offset + length));
  }

  writeString(offset: number, str: string): number {
    const buf = Buffer.from(str, "utf8");
    this.data.writeUInt16BE(buf.length, offset);
    buf.copy(this.data, offset + 2);
    this.isDirty = true;
    return 2 + buf.length;
  }

  readString(offset: number): { value: string; bytesRead: number } {
    const len = this.data.readUInt16BE(offset);
    const str = this.data.subarray(offset + 2, offset + 2 + len).toString("utf8");
    return { value: str, bytesRead: 2 + len };
  }

  writeNull(offset: number): number {
    this.data.writeUInt8(0, offset);
    this.isDirty = true;
    return 1;
  }

  writeValue(offset: number, value: any): number {
    if (value === null || value === undefined) {
      this.data.writeUInt8(0, offset);
      this.isDirty = true;
      return 1;
    }
    if (typeof value === "number") {
      if (Number.isInteger(value) && value >= -2147483648 && value <= 2147483647) {
        this.data.writeUInt8(1, offset);
        this.data.writeInt32BE(value, offset + 1);
        this.isDirty = true;
        return 5;
      }
      this.data.writeUInt8(2, offset);
      this.data.writeDoubleBE(value, offset + 1);
      this.isDirty = true;
      return 9;
    }
    if (typeof value === "string") {
      const buf = Buffer.from(value, "utf8");
      this.data.writeUInt8(3, offset);
      this.data.writeUInt16BE(buf.length, offset + 1);
      buf.copy(this.data, offset + 3);
      this.isDirty = true;
      return 3 + buf.length;
    }
    this.data.writeUInt8(0, offset);
    this.isDirty = true;
    return 1;
  }

  readValue(offset: number): { value: any; bytesRead: number } {
    const tag = this.data.readUInt8(offset);
    switch (tag) {
      case 0:
        return { value: null, bytesRead: 1 };
      case 1:
        return { value: this.data.readInt32BE(offset + 1), bytesRead: 5 };
      case 2:
        return { value: this.data.readDoubleBE(offset + 1), bytesRead: 9 };
      case 3: {
        const len = this.data.readUInt16BE(offset + 1);
        const str = this.data.subarray(offset + 3, offset + 3 + len).toString("utf8");
        return { value: str, bytesRead: 3 + len };
      }
      default:
        return { value: null, bytesRead: 1 };
    }
  }
}

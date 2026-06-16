export declare const PAGE_SIZE = 4096;
export declare enum PageType {
    META = 0,
    HEAP_DATA = 1,
    INDEX_INTERNAL = 2,
    INDEX_LEAF = 3,
    WAL_LOG = 4,
    FREE = 255
}
export declare class Page {
    data: Buffer;
    pageNumber: number;
    isDirty: boolean;
    pinCount: number;
    constructor(pageNumber?: number);
    getType(): PageType;
    setType(type: PageType): void;
    writeUint8(offset: number, value: number): void;
    readUint8(offset: number): number;
    writeUint16(offset: number, value: number): void;
    readUint16(offset: number): number;
    writeUint32(offset: number, value: number): void;
    readUint32(offset: number): number;
    writeFloat64(offset: number, value: number): void;
    readFloat64(offset: number): number;
    writeBytes(offset: number, src: Buffer, length?: number): void;
    readBytes(offset: number, length: number): Buffer;
    writeString(offset: number, str: string): number;
    readString(offset: number): {
        value: string;
        bytesRead: number;
    };
    writeNull(offset: number): number;
    writeValue(offset: number, value: any): number;
    readValue(offset: number): {
        value: any;
        bytesRead: number;
    };
}

"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Page = exports.PageType = exports.PAGE_SIZE = void 0;
exports.PAGE_SIZE = 4096;
var PageType;
(function (PageType) {
    PageType[PageType["META"] = 0] = "META";
    PageType[PageType["HEAP_DATA"] = 1] = "HEAP_DATA";
    PageType[PageType["INDEX_INTERNAL"] = 2] = "INDEX_INTERNAL";
    PageType[PageType["INDEX_LEAF"] = 3] = "INDEX_LEAF";
    PageType[PageType["WAL_LOG"] = 4] = "WAL_LOG";
    PageType[PageType["FREE"] = 255] = "FREE";
})(PageType || (exports.PageType = PageType = {}));
class Page {
    constructor(pageNumber = -1) {
        this.data = Buffer.alloc(exports.PAGE_SIZE);
        this.pageNumber = pageNumber;
        this.isDirty = false;
        this.pinCount = 0;
    }
    getType() {
        return this.data.readUInt8(0);
    }
    setType(type) {
        this.data.writeUInt8(type, 0);
        this.isDirty = true;
    }
    writeUint8(offset, value) {
        this.data.writeUInt8(value, offset);
        this.isDirty = true;
    }
    readUint8(offset) {
        return this.data.readUInt8(offset);
    }
    writeUint16(offset, value) {
        this.data.writeUInt16BE(value, offset);
        this.isDirty = true;
    }
    readUint16(offset) {
        return this.data.readUInt16BE(offset);
    }
    writeUint32(offset, value) {
        this.data.writeUInt32BE(value, offset);
        this.isDirty = true;
    }
    readUint32(offset) {
        return this.data.readUInt32BE(offset);
    }
    writeFloat64(offset, value) {
        this.data.writeDoubleBE(value, offset);
        this.isDirty = true;
    }
    readFloat64(offset) {
        return this.data.readDoubleBE(offset);
    }
    writeBytes(offset, src, length) {
        src.copy(this.data, offset, 0, length ?? src.length);
        this.isDirty = true;
    }
    readBytes(offset, length) {
        return Buffer.from(this.data.subarray(offset, offset + length));
    }
    writeString(offset, str) {
        const buf = Buffer.from(str, "utf8");
        this.data.writeUInt16BE(buf.length, offset);
        buf.copy(this.data, offset + 2);
        this.isDirty = true;
        return 2 + buf.length;
    }
    readString(offset) {
        const len = this.data.readUInt16BE(offset);
        const str = this.data.subarray(offset + 2, offset + 2 + len).toString("utf8");
        return { value: str, bytesRead: 2 + len };
    }
    writeNull(offset) {
        this.data.writeUInt8(0, offset);
        this.isDirty = true;
        return 1;
    }
    writeValue(offset, value) {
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
    readValue(offset) {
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
exports.Page = Page;
//# sourceMappingURL=page.js.map
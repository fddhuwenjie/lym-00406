"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.WAL = exports.WALRecordType = void 0;
const page_1 = require("./page");
var WALRecordType;
(function (WALRecordType) {
    WALRecordType[WALRecordType["BEGIN"] = 1] = "BEGIN";
    WALRecordType[WALRecordType["INSERT"] = 2] = "INSERT";
    WALRecordType[WALRecordType["DELETE"] = 3] = "DELETE";
    WALRecordType[WALRecordType["UPDATE"] = 4] = "UPDATE";
    WALRecordType[WALRecordType["COMMIT"] = 5] = "COMMIT";
    WALRecordType[WALRecordType["ROLLBACK"] = 6] = "ROLLBACK";
    WALRecordType[WALRecordType["CHECKPOINT"] = 7] = "CHECKPOINT";
})(WALRecordType || (exports.WALRecordType = WALRecordType = {}));
class WAL {
    constructor(bufferPool) {
        this.currentLogPage = null;
        this.bufferPool = bufferPool;
        this.logPageId = -1;
        this.logOffset = 0;
    }
    init() {
        const dm = this.bufferPool.getDiskManager();
        const pageCount = dm.getPageCount();
        if (pageCount > 1) {
            const metaPage = this.bufferPool.fetchPage(0);
            this.logPageId = metaPage.readUint32(5);
            this.bufferPool.unpinPage(0, false);
        }
        if (this.logPageId < 0 || this.logPageId === 0) {
            const page = this.bufferPool.newPage();
            page.setType(page_1.PageType.WAL_LOG);
            page.writeUint16(4, 0);
            this.logPageId = page.pageNumber;
            this.logOffset = 6;
            this.bufferPool.unpinPage(page.pageNumber, true);
            const metaPage = this.bufferPool.fetchPage(0);
            metaPage.writeUint32(5, this.logPageId);
            this.bufferPool.unpinPage(0, true);
        }
        else {
            const page = this.bufferPool.fetchPage(this.logPageId);
            this.logOffset = 6 + page.readUint16(4) * 100;
            this.bufferPool.unpinPage(this.logPageId, false);
        }
    }
    append(record) {
        if (this.logOffset + 100 > page_1.PAGE_SIZE) {
            if (this.currentLogPage) {
                this.bufferPool.unpinPage(this.currentLogPage.pageNumber, true);
            }
            const newPage = this.bufferPool.newPage();
            newPage.setType(page_1.PageType.WAL_LOG);
            newPage.writeUint16(4, 0);
            this.logPageId = newPage.pageNumber;
            this.logOffset = 6;
            this.currentLogPage = newPage;
        }
        if (!this.currentLogPage) {
            this.currentLogPage = this.bufferPool.fetchPage(this.logPageId);
        }
        const page = this.currentLogPage;
        const recordCount = page.readUint16(4);
        const off = 6 + recordCount * 100;
        page.writeUint32(off, record.txnId);
        page.writeUint8(off + 4, record.type);
        if (record.tableName) {
            const tblBuf = Buffer.from(record.tableName, "utf8");
            page.data.writeUInt16BE(Math.min(tblBuf.length, 30), off + 5);
            tblBuf.copy(page.data, off + 7, 0, Math.min(tblBuf.length, 30));
        }
        if (record.rid) {
            page.writeUint32(off + 37, record.rid.pageId);
            page.writeUint16(off + 41, record.rid.slotId);
        }
        if (record.beforeRow) {
            this.serializeRowValues(page, off + 43, record.beforeRow);
        }
        if (record.afterRow) {
            this.serializeRowValues(page, off + 71, record.afterRow);
        }
        page.writeUint16(4, recordCount + 1);
        this.logOffset = off + 100;
    }
    flush() {
        if (this.currentLogPage) {
            this.bufferPool.unpinPage(this.currentLogPage.pageNumber, true);
            this.currentLogPage = null;
        }
        this.bufferPool.flushAllPages();
    }
    getLogRecords(txnId) {
        const records = [];
        let pageId = this.logPageId;
        while (pageId >= 0) {
            const page = this.bufferPool.fetchPage(pageId);
            const count = page.readUint16(4);
            for (let i = 0; i < count; i++) {
                const off = 6 + i * 100;
                const rid_txnid = page.readUint32(off);
                if (rid_txnid !== txnId)
                    continue;
                const type = page.readUint8(off + 4);
                const tblLen = page.data.readUInt16BE(off + 5);
                const tableName = page.data.subarray(off + 7, off + 7 + tblLen).toString("utf8");
                const rid = { pageId: page.readUint32(off + 37), slotId: page.readUint16(off + 41) };
                const beforeRow = this.deserializeRowValues(page, off + 43);
                const afterRow = this.deserializeRowValues(page, off + 71);
                records.push({ txnId: rid_txnid, type, tableName, rid, beforeRow, afterRow });
            }
            this.bufferPool.unpinPage(page.pageNumber, false);
            break;
        }
        return records;
    }
    serializeRowValues(page, offset, values) {
        const len = Math.min(values.length, 7);
        page.writeUint8(offset, len);
        for (let i = 0; i < len; i++) {
            const val = values[i];
            const voff = offset + 1 + i * 4;
            if (val === null || val === undefined) {
                page.writeUint8(voff, 0);
            }
            else if (typeof val === "number") {
                if (Number.isInteger(val)) {
                    page.writeUint8(voff, 1);
                    page.data.writeInt32BE(val, voff + 1);
                }
                else {
                    page.writeUint8(voff, 2);
                    page.data.writeDoubleBE(val, voff + 1);
                }
            }
            else if (typeof val === "string") {
                page.writeUint8(voff, 3);
                const buf = Buffer.from(val.substring(0, 2), "utf8");
                buf.copy(page.data, voff + 1);
            }
            else if (typeof val === "boolean") {
                page.writeUint8(voff, 4);
                page.writeUint8(voff + 1, val ? 1 : 0);
            }
        }
    }
    deserializeRowValues(page, offset) {
        const len = page.readUint8(offset);
        const values = [];
        for (let i = 0; i < len; i++) {
            const voff = offset + 1 + i * 4;
            const tag = page.readUint8(voff);
            switch (tag) {
                case 0:
                    values.push(null);
                    break;
                case 1:
                    values.push(page.data.readInt32BE(voff + 1));
                    break;
                case 2:
                    values.push(page.data.readDoubleBE(voff + 1));
                    break;
                case 3:
                    values.push(page.data.subarray(voff + 1, voff + 3).toString("utf8"));
                    break;
                case 4:
                    values.push(page.readUint8(voff + 1) === 1);
                    break;
                default: values.push(null);
            }
        }
        return values;
    }
}
exports.WAL = WAL;
//# sourceMappingURL=wal.js.map
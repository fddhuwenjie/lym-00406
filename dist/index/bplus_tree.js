"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.BPlusTree = void 0;
const page_1 = require("../storage/page");
const INTERNAL_HEADER_SIZE = 10;
const LEAF_HEADER_SIZE = 14;
const KEY_MAX_LEN = 16;
const INTERNAL_ENTRY_SIZE = KEY_MAX_LEN + 4;
const LEAF_ENTRY_SIZE = KEY_MAX_LEN + 8;
const MAX_KEYS_INTERNAL = Math.floor((page_1.PAGE_SIZE - INTERNAL_HEADER_SIZE - 4) / INTERNAL_ENTRY_SIZE);
const MAX_KEYS_LEAF = Math.floor((page_1.PAGE_SIZE - LEAF_HEADER_SIZE) / LEAF_ENTRY_SIZE);
function serializeKey(key) {
    if (typeof key === "number") {
        if (Number.isInteger(key)) {
            const buf = Buffer.alloc(KEY_MAX_LEN);
            buf.writeUInt8(1, 0);
            buf.writeInt32BE(key, 1);
            return buf;
        }
        const buf = Buffer.alloc(KEY_MAX_LEN);
        buf.writeUInt8(2, 0);
        buf.writeDoubleBE(key, 1);
        return buf;
    }
    const str = String(key);
    const strBuf = Buffer.from(str, "utf8");
    const buf = Buffer.alloc(KEY_MAX_LEN);
    buf.writeUInt8(3, 0);
    buf.writeUInt16BE(Math.min(strBuf.length, KEY_MAX_LEN - 3), 1);
    strBuf.copy(buf, 3, 0, Math.min(strBuf.length, KEY_MAX_LEN - 3));
    return buf;
}
function deserializeKey(data, offset) {
    const tag = data.readUInt8(offset);
    switch (tag) {
        case 1:
            return { key: data.readInt32BE(offset + 1), bytesRead: KEY_MAX_LEN };
        case 2:
            return { key: data.readDoubleBE(offset + 1), bytesRead: KEY_MAX_LEN };
        case 3: {
            const len = data.readUInt16BE(offset + 1);
            return { key: data.subarray(offset + 3, offset + 3 + len).toString("utf8"), bytesRead: KEY_MAX_LEN };
        }
        default:
            return { key: 0, bytesRead: KEY_MAX_LEN };
    }
}
function compareKeys(a, b) {
    if (typeof a === "number" && typeof b === "number") {
        return a < b ? -1 : a > b ? 1 : 0;
    }
    if (typeof a === "string" && typeof b === "string") {
        return a < b ? -1 : a > b ? 1 : 0;
    }
    const sa = String(a);
    const sb = String(b);
    return sa < sb ? -1 : sa > sb ? 1 : 0;
}
class BPlusTree {
    constructor(rootPageId, bufferPool, unique = true) {
        this.bufferPool = bufferPool;
        this.rootPageId = rootPageId;
        this.unique = unique;
    }
    init() {
        if (this.rootPageId < 0) {
            const page = this.bufferPool.newPage();
            page.setType(page_1.PageType.INDEX_LEAF);
            page.writeUint16(4, 0);
            page.writeUint32(6, 0xFFFFFFFF);
            page.writeUint32(10, 0xFFFFFFFF);
            this.rootPageId = page.pageNumber;
            this.bufferPool.unpinPage(page.pageNumber, true);
        }
    }
    getRootPageId() {
        return this.rootPageId;
    }
    insert(key, rid) {
        const result = this.insertRecursive(this.rootPageId, key, rid);
        if (result.split) {
            const newRoot = this.bufferPool.newPage();
            newRoot.setType(page_1.PageType.INDEX_INTERNAL);
            this.writeInternalNode(newRoot, [result.split.key], [this.rootPageId, result.split.rightPage]);
            this.rootPageId = newRoot.pageNumber;
            this.bufferPool.unpinPage(newRoot.pageNumber, true);
        }
        return true;
    }
    search(key) {
        return this.searchRecursive(this.rootPageId, key);
    }
    rangeSearch(low, high) {
        const results = [];
        this.rangeSearchRecursive(this.rootPageId, low, high, results);
        return results;
    }
    delete(key, rid) {
        return this.deleteRecursive(this.rootPageId, key, rid);
    }
    getAll() {
        const results = [];
        let pageId = this.findLeftmostLeaf(this.rootPageId);
        while (pageId !== 0xFFFFFFFF) {
            const page = this.bufferPool.fetchPage(pageId);
            const entries = this.readLeafEntries(page);
            for (const e of entries) {
                results.push(e);
            }
            const nextPage = page.readUint32(6);
            this.bufferPool.unpinPage(page.pageNumber, false);
            pageId = nextPage;
        }
        return results;
    }
    readLeafEntries(page) {
        const keyCount = page.readUint16(4);
        const entries = [];
        for (let i = 0; i < keyCount; i++) {
            const keyOffset = LEAF_HEADER_SIZE + i * LEAF_ENTRY_SIZE;
            const { key } = deserializeKey(page.data, keyOffset);
            const pageIdRid = page.readUint32(keyOffset + KEY_MAX_LEN);
            const slotIdRid = page.readUint16(keyOffset + KEY_MAX_LEN + 4);
            entries.push({ key, rid: { pageId: pageIdRid, slotId: slotIdRid } });
        }
        return entries;
    }
    writeLeafEntries(page, entries, prevPage, nextPage) {
        page.setType(page_1.PageType.INDEX_LEAF);
        page.writeUint16(4, entries.length);
        page.writeUint32(6, nextPage);
        page.writeUint32(10, prevPage);
        for (let i = 0; i < entries.length; i++) {
            const offset = LEAF_HEADER_SIZE + i * LEAF_ENTRY_SIZE;
            const keyBuf = serializeKey(entries[i].key);
            keyBuf.copy(page.data, offset);
            page.writeUint32(offset + KEY_MAX_LEN, entries[i].rid.pageId);
            page.writeUint16(offset + KEY_MAX_LEN + 4, entries[i].rid.slotId);
        }
        const clearStart = LEAF_HEADER_SIZE + entries.length * LEAF_ENTRY_SIZE;
        if (clearStart < page_1.PAGE_SIZE) {
            Buffer.alloc(page_1.PAGE_SIZE - clearStart).copy(page.data, clearStart);
        }
    }
    readInternalEntries(page) {
        const keyCount = page.readUint16(4);
        const keys = [];
        const ptrs = [];
        ptrs.push(page.readUint32(INTERNAL_HEADER_SIZE));
        for (let i = 0; i < keyCount; i++) {
            const keyOffset = INTERNAL_HEADER_SIZE + 4 + i * INTERNAL_ENTRY_SIZE;
            const { key } = deserializeKey(page.data, keyOffset);
            keys.push(key);
            const ptrOffset = keyOffset + KEY_MAX_LEN;
            ptrs.push(page.readUint32(ptrOffset));
        }
        return { keys, ptrs };
    }
    writeInternalNode(page, keys, ptrs) {
        page.setType(page_1.PageType.INDEX_INTERNAL);
        page.writeUint16(4, keys.length);
        page.writeUint32(INTERNAL_HEADER_SIZE, ptrs[0]);
        for (let i = 0; i < keys.length; i++) {
            const keyOffset = INTERNAL_HEADER_SIZE + 4 + i * INTERNAL_ENTRY_SIZE;
            const keyBuf = serializeKey(keys[i]);
            keyBuf.copy(page.data, keyOffset);
            page.writeUint32(keyOffset + KEY_MAX_LEN, ptrs[i + 1]);
        }
        const clearStart = INTERNAL_HEADER_SIZE + 4 + keys.length * INTERNAL_ENTRY_SIZE;
        if (clearStart < page_1.PAGE_SIZE) {
            Buffer.alloc(Math.min(page_1.PAGE_SIZE - clearStart, 64)).copy(page.data, clearStart);
        }
    }
    insertRecursive(pageId, key, rid) {
        const page = this.bufferPool.fetchPage(pageId);
        const pageType = page.getType();
        if (pageType === page_1.PageType.INDEX_LEAF) {
            const entries = this.readLeafEntries(page);
            const nextPage = page.readUint32(6);
            const prevPage = page.readUint32(10);
            let insertPos = entries.length;
            for (let i = 0; i < entries.length; i++) {
                const cmp = compareKeys(key, entries[i].key);
                if (cmp === 0 && this.unique) {
                    this.bufferPool.unpinPage(page.pageNumber, false);
                    return {};
                }
                if (cmp < 0) {
                    insertPos = i;
                    break;
                }
            }
            entries.splice(insertPos, 0, { key, rid });
            if (entries.length <= MAX_KEYS_LEAF) {
                this.writeLeafEntries(page, entries, prevPage, nextPage);
                this.bufferPool.unpinPage(page.pageNumber, true);
                return {};
            }
            const mid = Math.ceil(entries.length / 2);
            const leftEntries = entries.slice(0, mid);
            const rightEntries = entries.slice(mid);
            this.writeLeafEntries(page, leftEntries, prevPage, 0xFFFFFFFF);
            const newPage = this.bufferPool.newPage();
            this.writeLeafEntries(newPage, rightEntries, page.pageNumber, nextPage);
            this.bufferPool.unpinPage(newPage.pageNumber, true);
            if (nextPage !== 0xFFFFFFFF) {
                const nextPg = this.bufferPool.fetchPage(nextPage);
                nextPg.writeUint32(10, newPage.pageNumber);
                this.bufferPool.unpinPage(nextPage, true);
            }
            page.writeUint32(6, newPage.pageNumber);
            this.bufferPool.unpinPage(page.pageNumber, true);
            return { split: { key: rightEntries[0].key, rightPage: newPage.pageNumber } };
        }
        const { keys, ptrs } = this.readInternalEntries(page);
        this.bufferPool.unpinPage(page.pageNumber, false);
        let childIndex = keys.length;
        for (let i = 0; i < keys.length; i++) {
            if (compareKeys(key, keys[i]) < 0) {
                childIndex = i;
                break;
            }
        }
        const childPageId = ptrs[childIndex];
        const result = this.insertRecursive(childPageId, key, rid);
        if (!result.split)
            return {};
        const splitKey = result.split.key;
        const rightPage = result.split.rightPage;
        keys.splice(childIndex, 0, splitKey);
        ptrs.splice(childIndex + 1, 0, rightPage);
        const parentPage = this.bufferPool.fetchPage(pageId);
        if (keys.length <= MAX_KEYS_INTERNAL) {
            this.writeInternalNode(parentPage, keys, ptrs);
            this.bufferPool.unpinPage(parentPage.pageNumber, true);
            return {};
        }
        const mid = Math.floor(keys.length / 2);
        const promoteKey = keys[mid];
        const leftKeys = keys.slice(0, mid);
        const leftPtrs = ptrs.slice(0, mid + 1);
        const rightKeys = keys.slice(mid + 1);
        const rightPtrs = ptrs.slice(mid + 1);
        this.writeInternalNode(parentPage, leftKeys, leftPtrs);
        const newPage = this.bufferPool.newPage();
        this.writeInternalNode(newPage, rightKeys, rightPtrs);
        this.bufferPool.unpinPage(newPage.pageNumber, true);
        this.bufferPool.unpinPage(parentPage.pageNumber, true);
        return { split: { key: promoteKey, rightPage: newPage.pageNumber } };
    }
    searchRecursive(pageId, key) {
        const page = this.bufferPool.fetchPage(pageId);
        const pageType = page.getType();
        if (pageType === page_1.PageType.INDEX_LEAF) {
            const results = [];
            const keyCount = page.readUint16(4);
            for (let i = 0; i < keyCount; i++) {
                const keyOffset = LEAF_HEADER_SIZE + i * LEAF_ENTRY_SIZE;
                const { key: leafKey } = deserializeKey(page.data, keyOffset);
                if (compareKeys(key, leafKey) === 0) {
                    const pageIdRid = page.readUint32(keyOffset + KEY_MAX_LEN);
                    const slotIdRid = page.readUint16(keyOffset + KEY_MAX_LEN + 4);
                    results.push({ pageId: pageIdRid, slotId: slotIdRid });
                }
            }
            this.bufferPool.unpinPage(page.pageNumber, false);
            return results;
        }
        const { keys, ptrs } = this.readInternalEntries(page);
        this.bufferPool.unpinPage(page.pageNumber, false);
        let childIndex = keys.length;
        for (let i = 0; i < keys.length; i++) {
            if (compareKeys(key, keys[i]) < 0) {
                childIndex = i;
                break;
            }
        }
        return this.searchRecursive(ptrs[childIndex], key);
    }
    rangeSearchRecursive(pageId, low, high, results) {
        const page = this.bufferPool.fetchPage(pageId);
        const pageType = page.getType();
        if (pageType === page_1.PageType.INDEX_LEAF) {
            const keyCount = page.readUint16(4);
            for (let i = 0; i < keyCount; i++) {
                const keyOffset = LEAF_HEADER_SIZE + i * LEAF_ENTRY_SIZE;
                const { key } = deserializeKey(page.data, keyOffset);
                if (low !== null && compareKeys(key, low) < 0)
                    continue;
                if (high !== null && compareKeys(key, high) > 0) {
                    this.bufferPool.unpinPage(page.pageNumber, false);
                    return;
                }
                const pageIdRid = page.readUint32(keyOffset + KEY_MAX_LEN);
                const slotIdRid = page.readUint16(keyOffset + KEY_MAX_LEN + 4);
                results.push({ key, rid: { pageId: pageIdRid, slotId: slotIdRid } });
            }
            const nextPage = page.readUint32(6);
            this.bufferPool.unpinPage(page.pageNumber, false);
            if (nextPage !== 0xFFFFFFFF && (high === null || results.length === 0 || compareKeys(results[results.length - 1].key, high) <= 0)) {
                this.rangeSearchRecursive(nextPage, low, high, results);
            }
            return;
        }
        const { keys, ptrs } = this.readInternalEntries(page);
        this.bufferPool.unpinPage(page.pageNumber, false);
        for (let i = 0; i <= keys.length; i++) {
            let shouldDescend = true;
            if (i > 0 && high !== null && compareKeys(high, keys[i - 1]) < 0)
                shouldDescend = false;
            if (i < keys.length && low !== null && compareKeys(low, keys[i]) >= 0)
                shouldDescend = false;
            if (shouldDescend) {
                this.rangeSearchRecursive(ptrs[i], low, high, results);
            }
        }
    }
    deleteRecursive(pageId, key, rid) {
        const page = this.bufferPool.fetchPage(pageId);
        const pageType = page.getType();
        if (pageType === page_1.PageType.INDEX_LEAF) {
            const keyCount = page.readUint16(4);
            const entrySize = LEAF_ENTRY_SIZE;
            for (let i = 0; i < keyCount; i++) {
                const keyOffset = LEAF_HEADER_SIZE + i * entrySize;
                const { key: leafKey } = deserializeKey(page.data, keyOffset);
                if (compareKeys(key, leafKey) === 0) {
                    if (rid) {
                        const existingPageId = page.readUint32(keyOffset + KEY_MAX_LEN);
                        const existingSlotId = page.readUint16(keyOffset + KEY_MAX_LEN + 4);
                        if (existingPageId !== rid.pageId || existingSlotId !== rid.slotId)
                            continue;
                    }
                    for (let j = i; j < keyCount - 1; j++) {
                        const srcOff = LEAF_HEADER_SIZE + (j + 1) * entrySize;
                        const dstOff = LEAF_HEADER_SIZE + j * entrySize;
                        page.readBytes(srcOff, entrySize).copy(page.data, dstOff);
                    }
                    page.writeUint16(4, keyCount - 1);
                    this.bufferPool.unpinPage(page.pageNumber, true);
                    return true;
                }
            }
            this.bufferPool.unpinPage(page.pageNumber, false);
            return false;
        }
        const { keys, ptrs } = this.readInternalEntries(page);
        this.bufferPool.unpinPage(page.pageNumber, false);
        let childIndex = keys.length;
        for (let i = 0; i < keys.length; i++) {
            if (compareKeys(key, keys[i]) < 0) {
                childIndex = i;
                break;
            }
        }
        return this.deleteRecursive(ptrs[childIndex], key, rid);
    }
    findLeftmostLeaf(pageId) {
        const page = this.bufferPool.fetchPage(pageId);
        if (page.getType() === page_1.PageType.INDEX_LEAF) {
            this.bufferPool.unpinPage(page.pageNumber, false);
            return pageId;
        }
        const firstChild = page.readUint32(INTERNAL_HEADER_SIZE);
        this.bufferPool.unpinPage(page.pageNumber, false);
        return this.findLeftmostLeaf(firstChild);
    }
}
exports.BPlusTree = BPlusTree;
//# sourceMappingURL=bplus_tree.js.map
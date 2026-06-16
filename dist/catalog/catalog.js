"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Catalog = void 0;
const heap_table_1 = require("./heap_table");
class Catalog {
    constructor(bufferPool) {
        this.tables = new Map();
        this.indexes = new Map();
        this.heapTables = new Map();
        this.stats = new Map();
        this.metaPageId = 0;
        this.columnDistinctValues = new Map();
        this.bufferPool = bufferPool;
    }
    load() {
        const page = this.bufferPool.fetchPage(this.metaPageId);
        let offset = 1;
        const tableCount = page.readUint16(offset);
        offset += 2;
        for (let i = 0; i < tableCount; i++) {
            const { value: name, bytesRead: nb } = page.readString(offset);
            offset += nb;
            const colCount = page.readUint16(offset);
            offset += 2;
            const columns = [];
            for (let j = 0; j < colCount; j++) {
                const { value: colName, bytesRead: cnb } = page.readString(offset);
                offset += cnb;
                const { value: dtStr, bytesRead: dtb } = page.readString(offset);
                offset += dtb;
                const pk = page.readUint8(offset) === 1;
                offset += 1;
                const nn = page.readUint8(offset) === 1;
                offset += 1;
                const uq = page.readUint8(offset) === 1;
                offset += 1;
                const vl = page.readUint16(offset);
                offset += 2;
                columns.push({ name: colName, dataType: dtStr, primaryKey: pk, notNull: nn, unique: uq, varcharLen: vl });
            }
            const firstPage = page.readUint32(offset);
            offset += 4;
            const pageCount = page.readUint32(offset);
            offset += 4;
            const pkCol = columns.find(c => c.primaryKey);
            const schema = { name, columns, primaryKeyColumn: pkCol?.name, firstPage, pageCount };
            this.tables.set(name, schema);
            const heap = new heap_table_1.HeapTable(schema, this.bufferPool);
            this.heapTables.set(name, heap);
        }
        const indexCount = page.readUint16(offset);
        offset += 2;
        for (let i = 0; i < indexCount; i++) {
            const { value: idxName, bytesRead: inb } = page.readString(offset);
            offset += inb;
            const { value: tblName, bytesRead: tnb } = page.readString(offset);
            offset += tnb;
            const colCount = page.readUint16(offset);
            offset += 2;
            const cols = [];
            for (let j = 0; j < colCount; j++) {
                const { value: colName, bytesRead: cnb } = page.readString(offset);
                offset += cnb;
                cols.push(colName);
            }
            const unique = page.readUint8(offset) === 1;
            offset += 1;
            const rootPage = page.readUint32(offset);
            offset += 4;
            this.indexes.set(idxName, { name: idxName, tableName: tblName, columns: cols, unique, rootPage });
        }
        this.bufferPool.unpinPage(this.metaPageId, false);
    }
    save() {
        const page = this.bufferPool.fetchPage(this.metaPageId);
        let offset = 1;
        page.writeUint16(offset, this.tables.size);
        offset += 2;
        for (const [name, schema] of this.tables) {
            offset += page.writeString(offset, name);
            page.writeUint16(offset, schema.columns.length);
            offset += 2;
            for (const col of schema.columns) {
                offset += page.writeString(offset, col.name);
                offset += page.writeString(offset, col.dataType);
                page.writeUint8(offset, col.primaryKey ? 1 : 0);
                offset += 1;
                page.writeUint8(offset, col.notNull ? 1 : 0);
                offset += 1;
                page.writeUint8(offset, col.unique ? 1 : 0);
                offset += 1;
                page.writeUint16(offset, col.varcharLen || 0);
                offset += 2;
            }
            page.writeUint32(offset, schema.firstPage);
            offset += 4;
            page.writeUint32(offset, schema.pageCount);
            offset += 4;
        }
        page.writeUint16(offset, this.indexes.size);
        offset += 2;
        for (const [idxName, info] of this.indexes) {
            offset += page.writeString(offset, idxName);
            offset += page.writeString(offset, info.tableName);
            page.writeUint16(offset, info.columns.length);
            offset += 2;
            for (const col of info.columns) {
                offset += page.writeString(offset, col);
            }
            page.writeUint8(offset, info.unique ? 1 : 0);
            offset += 1;
            page.writeUint32(offset, info.rootPage);
            offset += 4;
        }
        this.bufferPool.unpinPage(this.metaPageId, true);
    }
    createTable(name, columns) {
        const pkCol = columns.find(c => c.primaryKey);
        const schema = { name, columns, primaryKeyColumn: pkCol?.name, firstPage: -1, pageCount: 0 };
        const heap = new heap_table_1.HeapTable(schema, this.bufferPool);
        heap.init();
        this.tables.set(name, schema);
        this.heapTables.set(name, heap);
        const columnStats = new Map();
        for (const col of columns) {
            columnStats.set(col.name, { ndv: 0, nullCount: 0 });
        }
        this.stats.set(name, { rowCount: 0, columnStats });
        this.save();
        return schema;
    }
    updateStatsOnInsert(tableName, row) {
        const tableStats = this.stats.get(tableName);
        if (!tableStats)
            return;
        const schema = this.tables.get(tableName);
        if (!schema)
            return;
        tableStats.rowCount++;
        for (let i = 0; i < schema.columns.length; i++) {
            const col = schema.columns[i];
            const colStats = tableStats.columnStats.get(col.name);
            const val = row.values[i];
            if (val === null || val === undefined) {
                colStats.nullCount++;
            }
            else {
                if (colStats.minValue === undefined || val < colStats.minValue) {
                    colStats.minValue = val;
                }
                if (colStats.maxValue === undefined || val > colStats.maxValue) {
                    colStats.maxValue = val;
                }
                const distinctVals = this.getColumnDistinctValues(tableName, col.name);
                distinctVals.add(val);
                colStats.ndv = distinctVals.size;
            }
        }
    }
    getColumnDistinctValues(tableName, columnName) {
        let tableMap = this.columnDistinctValues.get(tableName);
        if (!tableMap) {
            tableMap = new Map();
            this.columnDistinctValues.set(tableName, tableMap);
        }
        let colSet = tableMap.get(columnName);
        if (!colSet) {
            colSet = new Set();
            tableMap.set(columnName, colSet);
        }
        return colSet;
    }
    getTableStats(tableName) {
        return this.stats.get(tableName);
    }
    getColumnStats(tableName, columnName) {
        const tableStats = this.stats.get(tableName);
        return tableStats?.columnStats.get(columnName);
    }
    dropTable(name) {
        if (!this.tables.has(name))
            return false;
        const toDelete = [];
        for (const [idxName, info] of this.indexes) {
            if (info.tableName === name)
                toDelete.push(idxName);
        }
        for (const idxName of toDelete) {
            this.indexes.delete(idxName);
        }
        this.tables.delete(name);
        this.heapTables.delete(name);
        this.stats.delete(name);
        this.columnDistinctValues.delete(name);
        this.save();
        return true;
    }
    getTable(name) {
        return this.tables.get(name);
    }
    getHeapTable(name) {
        return this.heapTables.get(name);
    }
    addIndex(info) {
        this.indexes.set(info.name, info);
        this.save();
    }
    getIndex(name) {
        return this.indexes.get(name);
    }
    getIndexesForTable(tableName) {
        const result = [];
        for (const [, info] of this.indexes) {
            if (info.tableName === tableName)
                result.push(info);
        }
        return result;
    }
    getAllIndexes() {
        return Array.from(this.indexes.values());
    }
    getTableNames() {
        return Array.from(this.tables.keys());
    }
}
exports.Catalog = Catalog;
//# sourceMappingURL=catalog.js.map
"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.Database = void 0;
const fs = __importStar(require("fs"));
const disk_manager_1 = require("./storage/disk_manager");
const buffer_pool_1 = require("./storage/buffer_pool");
const wal_1 = require("./storage/wal");
const catalog_1 = require("./catalog/catalog");
const bplus_tree_1 = require("./index/bplus_tree");
const parser_1 = require("./sql/parser");
const executor_1 = require("./execution/executor");
const evaluator_1 = require("./execution/evaluator");
class Database {
    constructor(filename) {
        this.activeTxn = new Map();
        this.nextTxnId = 1;
        if (fs.existsSync(filename))
            fs.unlinkSync(filename);
        this.diskManager = new disk_manager_1.DiskManager(filename);
        this.bufferPool = new buffer_pool_1.BufferPool(this.diskManager);
        this.wal = new wal_1.WAL(this.bufferPool);
        this.wal.init();
        this.catalog = new catalog_1.Catalog(this.bufferPool);
        this.catalog.load();
        this.executor = new executor_1.Executor(this.catalog, this.bufferPool);
    }
    execute(sql) {
        const parser = new parser_1.Parser(sql);
        const stmt = parser.parse();
        return this.executeStatement(stmt);
    }
    executeStatement(stmt) {
        switch (stmt.type) {
            case "create_table": return this.executeCreateTable(stmt);
            case "drop_table": return this.executeDropTable(stmt);
            case "create_index": return this.executeCreateIndex(stmt);
            case "insert": return this.executeInsert(stmt);
            case "select": return this.executeSelect(stmt);
            case "update": return this.executeUpdate(stmt);
            case "delete": return this.executeDelete(stmt);
            case "begin": return this.executeBegin();
            case "commit": return this.executeCommit();
            case "rollback": return this.executeRollback();
            case "explain": return this.executeExplain(stmt);
            default: return "Unknown statement";
        }
    }
    executeExplain(stmt) {
        if (stmt.statement.type !== "select") {
            throw new Error("EXPLAIN is only supported for SELECT statements");
        }
        return this.executor.executeExplain(stmt.statement);
    }
    executeCreateTable(stmt) {
        if (this.catalog.getTable(stmt.table)) {
            if (stmt.ifNotExists)
                return `Table '${stmt.table}' already exists`;
            throw new Error(`Table '${stmt.table}' already exists`);
        }
        const columns = stmt.columns.map((col) => ({
            name: col.name,
            dataType: col.dataType,
            primaryKey: col.primaryKey || false,
            notNull: col.notNull || col.primaryKey || false,
            unique: col.unique || false,
            varcharLen: 0,
        }));
        this.catalog.createTable(stmt.table, columns);
        return `Table '${stmt.table}' created`;
    }
    executeDropTable(stmt) {
        if (!this.catalog.getTable(stmt.table)) {
            if (stmt.ifExists)
                return `Table '${stmt.table}' does not exist`;
            throw new Error(`Table '${stmt.table}' does not exist`);
        }
        this.catalog.dropTable(stmt.table);
        return `Table '${stmt.table}' dropped`;
    }
    executeCreateIndex(stmt) {
        const schema = this.catalog.getTable(stmt.table);
        if (!schema)
            throw new Error(`Table '${stmt.table}' not found`);
        const heapTable = this.catalog.getHeapTable(stmt.table);
        if (!heapTable)
            throw new Error(`Heap table '${stmt.table}' not found`);
        const tree = new bplus_tree_1.BPlusTree(-1, this.bufferPool, stmt.unique);
        tree.init();
        const colIdx = stmt.columns.map(cn => {
            const idx = schema.columns.findIndex(c => c.name === cn);
            if (idx < 0)
                throw new Error(`Column '${cn}' not found in table '${stmt.table}'`);
            return idx;
        });
        const rows = heapTable.scan();
        for (const { rid, row } of rows) {
            const key = this.makeCompositeKey(row, colIdx);
            tree.insert(key, rid);
        }
        const indexInfo = {
            name: stmt.indexName,
            tableName: stmt.table,
            columns: stmt.columns,
            unique: stmt.unique,
            rootPage: tree.getRootPageId(),
        };
        this.catalog.addIndex(indexInfo);
        return `Index '${stmt.indexName}' created on ${stmt.table}(${stmt.columns.join(", ")})`;
    }
    makeCompositeKey(row, colIndices) {
        if (colIndices.length === 1)
            return row.values[colIndices[0]];
        return colIndices.map(i => String(row.values[i] ?? "")).join("\0");
    }
    executeInsert(stmt) {
        const schema = this.catalog.getTable(stmt.table);
        if (!schema)
            throw new Error(`Table '${stmt.table}' not found`);
        const heapTable = this.catalog.getHeapTable(stmt.table);
        if (!heapTable)
            throw new Error(`Heap table '${stmt.table}' not found`);
        let count = 0;
        for (const valueSet of stmt.values) {
            const values = this.resolveInsertValues(stmt, schema, valueSet);
            const rid = heapTable.insert({ values });
            const indexes = this.catalog.getIndexesForTable(stmt.table);
            for (const index of indexes) {
                const colIdx = index.columns.map(cn => schema.columns.findIndex(c => c.name === cn));
                const key = this.makeCompositeKey({ values }, colIdx);
                const tree = new bplus_tree_1.BPlusTree(index.rootPage, this.bufferPool, index.unique);
                tree.insert(key, rid);
            }
            this.catalog.updateStatsOnInsert(stmt.table, { values });
            const txn = this.getCurrentTxn();
            if (txn) {
                txn.inserts.push({ tableName: stmt.table, rid });
                this.wal.append({ txnId: this.nextTxnId - 1, type: wal_1.WALRecordType.INSERT, tableName: stmt.table, rid, afterRow: values });
            }
            count++;
        }
        return `${count} row(s) inserted`;
    }
    resolveInsertValues(stmt, schema, valueSet) {
        const values = new Array(schema.columns.length).fill(null);
        if (stmt.columns && stmt.columns.length > 0) {
            for (let i = 0; i < stmt.columns.length; i++) {
                const colIdx = schema.columns.findIndex(c => c.name === stmt.columns[i]);
                if (colIdx < 0)
                    throw new Error(`Column '${stmt.columns[i]}' not found`);
                values[colIdx] = this.castValue(valueSet[i], schema.columns[colIdx].dataType);
            }
        }
        else {
            for (let i = 0; i < Math.min(valueSet.length, schema.columns.length); i++) {
                values[i] = this.castValue(valueSet[i], schema.columns[i].dataType);
            }
        }
        return values;
    }
    castValue(value, dataType) {
        if (value === null || value === undefined)
            return null;
        switch (dataType) {
            case "INT":
                return typeof value === "number" ? (Number.isInteger(value) ? value : Math.floor(value)) : parseInt(String(value), 10) || 0;
            case "FLOAT":
            case "DOUBLE":
                return typeof value === "number" ? value : parseFloat(String(value)) || 0;
            case "VARCHAR":
            case "TEXT":
                return String(value);
            case "BOOLEAN":
                return !!value;
            default:
                return value;
        }
    }
    executeSelect(stmt) {
        return this.executor.executeSelect(stmt);
    }
    executeUpdate(stmt) {
        const schema = this.catalog.getTable(stmt.table);
        if (!schema)
            throw new Error(`Table '${stmt.table}' not found`);
        const heapTable = this.catalog.getHeapTable(stmt.table);
        if (!heapTable)
            throw new Error(`Heap table '${stmt.table}' not found`);
        const rows = heapTable.scan();
        let count = 0;
        for (const { rid, row } of rows) {
            if (stmt.where) {
                const ctx = (0, evaluator_1.createRowContext)(schema.columns, row.values);
                if (!(0, evaluator_1.evaluate)(stmt.where, ctx))
                    continue;
            }
            const newValues = [...row.values];
            for (const set of stmt.sets) {
                const colIdx = schema.columns.findIndex(c => c.name === set.column);
                if (colIdx < 0)
                    throw new Error(`Column '${set.column}' not found`);
                const ctx = (0, evaluator_1.createRowContext)(schema.columns, newValues);
                newValues[colIdx] = (0, evaluator_1.evaluate)(set.value, ctx);
            }
            const oldRid = { ...rid };
            const indexes = this.catalog.getIndexesForTable(stmt.table);
            for (const index of indexes) {
                const colIdx = index.columns.map(cn => schema.columns.findIndex(c => c.name === cn));
                const oldKey = this.makeCompositeKey(row, colIdx);
                const tree = new bplus_tree_1.BPlusTree(index.rootPage, this.bufferPool, index.unique);
                tree.delete(oldKey, oldRid);
            }
            heapTable.update(rid, { values: newValues });
            for (const index of indexes) {
                const colIdx = index.columns.map(cn => schema.columns.findIndex(c => c.name === cn));
                const newKey = this.makeCompositeKey({ values: newValues }, colIdx);
                const tree = new bplus_tree_1.BPlusTree(index.rootPage, this.bufferPool, index.unique);
                tree.insert(newKey, rid);
            }
            const txn = this.getCurrentTxn();
            if (txn) {
                txn.updates.push({ tableName: stmt.table, rid: oldRid, beforeRow: row.values, afterRow: newValues });
                this.wal.append({ txnId: this.nextTxnId - 1, type: wal_1.WALRecordType.UPDATE, tableName: stmt.table, rid: oldRid, beforeRow: row.values, afterRow: newValues });
            }
            count++;
        }
        return `${count} row(s) updated`;
    }
    executeDelete(stmt) {
        const schema = this.catalog.getTable(stmt.table);
        if (!schema)
            throw new Error(`Table '${stmt.table}' not found`);
        const heapTable = this.catalog.getHeapTable(stmt.table);
        if (!heapTable)
            throw new Error(`Heap table '${stmt.table}' not found`);
        const rows = heapTable.scan();
        let count = 0;
        for (const { rid, row } of rows) {
            if (stmt.where) {
                const ctx = (0, evaluator_1.createRowContext)(schema.columns, row.values);
                if (!(0, evaluator_1.evaluate)(stmt.where, ctx))
                    continue;
            }
            const indexes = this.catalog.getIndexesForTable(stmt.table);
            for (const index of indexes) {
                const colIdx = index.columns.map(cn => schema.columns.findIndex(c => c.name === cn));
                const key = this.makeCompositeKey(row, colIdx);
                const tree = new bplus_tree_1.BPlusTree(index.rootPage, this.bufferPool, index.unique);
                tree.delete(key, rid);
            }
            heapTable.delete(rid);
            const txn = this.getCurrentTxn();
            if (txn) {
                txn.deletes.push({ tableName: stmt.table, rid, row: row.values });
                this.wal.append({ txnId: this.nextTxnId - 1, type: wal_1.WALRecordType.DELETE, tableName: stmt.table, rid, beforeRow: row.values });
            }
            count++;
        }
        return `${count} row(s) deleted`;
    }
    executeBegin() {
        const txnId = this.nextTxnId++;
        this.activeTxn.set(txnId, { inserts: [], deletes: [], updates: [] });
        this.wal.append({ txnId, type: wal_1.WALRecordType.BEGIN });
        return `Transaction ${txnId} started`;
    }
    executeCommit() {
        const txnId = this.nextTxnId - 1;
        const txn = this.activeTxn.get(txnId);
        if (!txn)
            return "No active transaction";
        this.wal.append({ txnId, type: wal_1.WALRecordType.COMMIT });
        this.wal.flush();
        this.activeTxn.delete(txnId);
        return `Transaction ${txnId} committed`;
    }
    executeRollback() {
        const txnId = this.nextTxnId - 1;
        const txn = this.activeTxn.get(txnId);
        if (!txn)
            return "No active transaction";
        for (let i = txn.updates.length - 1; i >= 0; i--) {
            const upd = txn.updates[i];
            const schema = this.catalog.getTable(upd.tableName);
            const heapTable = this.catalog.getHeapTable(upd.tableName);
            if (schema && heapTable) {
                heapTable.update(upd.rid, { values: upd.beforeRow });
                const indexes = this.catalog.getIndexesForTable(upd.tableName);
                for (const index of indexes) {
                    const colIdx = index.columns.map(cn => schema.columns.findIndex(c => c.name === cn));
                    const newKey = this.makeCompositeKey({ values: upd.afterRow }, colIdx);
                    const oldKey = this.makeCompositeKey({ values: upd.beforeRow }, colIdx);
                    const tree = new bplus_tree_1.BPlusTree(index.rootPage, this.bufferPool, index.unique);
                    tree.delete(newKey, upd.rid);
                    tree.insert(oldKey, upd.rid);
                }
            }
        }
        for (let i = txn.inserts.length - 1; i >= 0; i--) {
            const ins = txn.inserts[i];
            const schema = this.catalog.getTable(ins.tableName);
            const heapTable = this.catalog.getHeapTable(ins.tableName);
            if (schema && heapTable) {
                const indexes = this.catalog.getIndexesForTable(ins.tableName);
                for (const index of indexes) {
                    const tree = new bplus_tree_1.BPlusTree(index.rootPage, this.bufferPool, index.unique);
                    const row = heapTable.getRow(ins.rid);
                    if (row) {
                        const colIdx = index.columns.map(cn => schema.columns.findIndex(c => c.name === cn));
                        const key = this.makeCompositeKey(row, colIdx);
                        tree.delete(key, ins.rid);
                    }
                }
                heapTable.delete(ins.rid);
            }
        }
        for (const del of txn.deletes) {
            const schema = this.catalog.getTable(del.tableName);
            const heapTable = this.catalog.getHeapTable(del.tableName);
            if (schema && heapTable) {
                const newRid = heapTable.insert({ values: del.row });
                const indexes = this.catalog.getIndexesForTable(del.tableName);
                for (const index of indexes) {
                    const colIdx = index.columns.map(cn => schema.columns.findIndex(c => c.name === cn));
                    const key = this.makeCompositeKey({ values: del.row }, colIdx);
                    const tree = new bplus_tree_1.BPlusTree(index.rootPage, this.bufferPool, index.unique);
                    tree.insert(key, newRid);
                }
            }
        }
        this.wal.append({ txnId, type: wal_1.WALRecordType.ROLLBACK });
        this.activeTxn.delete(txnId);
        return `Transaction ${txnId} rolled back`;
    }
    getCurrentTxn() {
        return this.activeTxn.get(this.nextTxnId - 1) || null;
    }
    close() {
        this.catalog.save();
        this.bufferPool.flushAllPages();
        this.bufferPool.close();
    }
}
exports.Database = Database;
//# sourceMappingURL=database.js.map
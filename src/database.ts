import * as fs from "fs";
import { DiskManager } from "./storage/disk_manager";
import { BufferPool } from "./storage/buffer_pool";
import { WAL, WALRecordType } from "./storage/wal";
import { Catalog } from "./catalog/catalog";
import { ColumnDef } from "./catalog/types";
import { BPlusTree } from "./index/bplus_tree";
import { Parser } from "./sql/parser";
import { SQLStatement, DataType } from "./sql/ast";
import { Executor, QueryResult } from "./execution/executor";
import { evaluate, createRowContext } from "./execution/evaluator";

interface TxnState {
  inserts: { tableName: string; rid: { pageId: number; slotId: number } }[];
  deletes: { tableName: string; rid: { pageId: number; slotId: number }; row: any[] }[];
  updates: { tableName: string; rid: { pageId: number; slotId: number }; beforeRow: any[]; afterRow: any[] }[];
}

export class Database {
  private diskManager: DiskManager;
  private bufferPool: BufferPool;
  private wal: WAL;
  private catalog: Catalog;
  private executor: Executor;
  private activeTxn: Map<number, TxnState> = new Map();
  private nextTxnId: number = 1;

  constructor(filename: string) {
    if (fs.existsSync(filename)) fs.unlinkSync(filename);
    this.diskManager = new DiskManager(filename);
    this.bufferPool = new BufferPool(this.diskManager);
    this.wal = new WAL(this.bufferPool);
    this.wal.init();
    this.catalog = new Catalog(this.bufferPool);
    this.catalog.load();
    this.executor = new Executor(this.catalog, this.bufferPool);
  }

  execute(sql: string): string | QueryResult {
    const parser = new Parser(sql);
    const stmt = parser.parse();
    return this.executeStatement(stmt);
  }

  private executeStatement(stmt: SQLStatement): string | QueryResult {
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

  private executeExplain(stmt: { type: "explain"; statement: SQLStatement }): QueryResult {
    if (stmt.statement.type !== "select") {
      throw new Error("EXPLAIN is only supported for SELECT statements");
    }
    return this.executor.executeExplain(stmt.statement);
  }

  private executeCreateTable(stmt: any): string {
    if (this.catalog.getTable(stmt.table)) {
      if (stmt.ifNotExists) return `Table '${stmt.table}' already exists`;
      throw new Error(`Table '${stmt.table}' already exists`);
    }
    const columns = stmt.columns.map((col: any) => ({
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

  private executeDropTable(stmt: { table: string; ifExists: boolean }): string {
    if (!this.catalog.getTable(stmt.table)) {
      if (stmt.ifExists) return `Table '${stmt.table}' does not exist`;
      throw new Error(`Table '${stmt.table}' does not exist`);
    }
    this.catalog.dropTable(stmt.table);
    return `Table '${stmt.table}' dropped`;
  }

  private executeCreateIndex(stmt: { indexName: string; table: string; columns: string[]; unique: boolean }): string {
    const schema = this.catalog.getTable(stmt.table);
    if (!schema) throw new Error(`Table '${stmt.table}' not found`);
    const heapTable = this.catalog.getHeapTable(stmt.table);
    if (!heapTable) throw new Error(`Heap table '${stmt.table}' not found`);

    const tree = new BPlusTree(-1, this.bufferPool, stmt.unique);
    tree.init();

    const colIdx = stmt.columns.map(cn => {
      const idx = schema.columns.findIndex(c => c.name === cn);
      if (idx < 0) throw new Error(`Column '${cn}' not found in table '${stmt.table}'`);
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

  private makeCompositeKey(row: { values: any[] }, colIndices: number[]): any {
    if (colIndices.length === 1) return row.values[colIndices[0]];
    return colIndices.map(i => String(row.values[i] ?? "")).join("\0");
  }

  private executeInsert(stmt: { table: string; columns?: string[]; values: any[][] }): string {
    const schema = this.catalog.getTable(stmt.table);
    if (!schema) throw new Error(`Table '${stmt.table}' not found`);
    const heapTable = this.catalog.getHeapTable(stmt.table);
    if (!heapTable) throw new Error(`Heap table '${stmt.table}' not found`);

    let count = 0;
    for (const valueSet of stmt.values) {
      const values = this.resolveInsertValues(stmt, schema, valueSet);
      const rid = heapTable.insert({ values });

      const indexes = this.catalog.getIndexesForTable(stmt.table);
      for (const index of indexes) {
        const colIdx = index.columns.map(cn => schema.columns.findIndex(c => c.name === cn));
        const key = this.makeCompositeKey({ values }, colIdx);
        const tree = new BPlusTree(index.rootPage, this.bufferPool, index.unique);
        tree.insert(key, rid);
      }

      this.catalog.updateStatsOnInsert(stmt.table, { values });

      const txn = this.getCurrentTxn();
      if (txn) {
        txn.inserts.push({ tableName: stmt.table, rid });
        this.wal.append({ txnId: this.nextTxnId - 1, type: WALRecordType.INSERT, tableName: stmt.table, rid, afterRow: values });
      }
      count++;
    }
    return `${count} row(s) inserted`;
  }

  private resolveInsertValues(stmt: { columns?: string[]; values: any[][] }, schema: { columns: ColumnDef[] }, valueSet: any[]): any[] {
    const values = new Array(schema.columns.length).fill(null);
    if (stmt.columns && stmt.columns.length > 0) {
      for (let i = 0; i < stmt.columns.length; i++) {
        const colIdx = schema.columns.findIndex(c => c.name === stmt.columns![i]);
        if (colIdx < 0) throw new Error(`Column '${stmt.columns![i]}' not found`);
        values[colIdx] = this.castValue(valueSet[i], schema.columns[colIdx].dataType);
      }
    } else {
      for (let i = 0; i < Math.min(valueSet.length, schema.columns.length); i++) {
        values[i] = this.castValue(valueSet[i], schema.columns[i].dataType);
      }
    }
    return values;
  }

  private castValue(value: any, dataType: DataType): any {
    if (value === null || value === undefined) return null;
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

  private executeSelect(stmt: any): QueryResult {
    return this.executor.executeSelect(stmt);
  }

  private executeUpdate(stmt: { table: string; sets: { column: string; value: any }[]; where?: any }): string {
    const schema = this.catalog.getTable(stmt.table);
    if (!schema) throw new Error(`Table '${stmt.table}' not found`);
    const heapTable = this.catalog.getHeapTable(stmt.table);
    if (!heapTable) throw new Error(`Heap table '${stmt.table}' not found`);

    const rows = heapTable.scan();
    let count = 0;

    for (const { rid, row } of rows) {
      if (stmt.where) {
        const ctx = createRowContext(schema.columns, row.values);
        if (!evaluate(stmt.where, ctx)) continue;
      }

      const newValues = [...row.values];
      for (const set of stmt.sets) {
        const colIdx = schema.columns.findIndex(c => c.name === set.column);
        if (colIdx < 0) throw new Error(`Column '${set.column}' not found`);
        const ctx = createRowContext(schema.columns, newValues);
        newValues[colIdx] = evaluate(set.value, ctx);
      }

      const oldRid = { ...rid };
      const indexes = this.catalog.getIndexesForTable(stmt.table);
      for (const index of indexes) {
        const colIdx = index.columns.map(cn => schema.columns.findIndex(c => c.name === cn));
        const oldKey = this.makeCompositeKey(row, colIdx);
        const tree = new BPlusTree(index.rootPage, this.bufferPool, index.unique);
        tree.delete(oldKey, oldRid);
      }

      heapTable.update(rid, { values: newValues });

      for (const index of indexes) {
        const colIdx = index.columns.map(cn => schema.columns.findIndex(c => c.name === cn));
        const newKey = this.makeCompositeKey({ values: newValues }, colIdx);
        const tree = new BPlusTree(index.rootPage, this.bufferPool, index.unique);
        tree.insert(newKey, rid);
      }

      const txn = this.getCurrentTxn();
      if (txn) {
        txn.updates.push({ tableName: stmt.table, rid: oldRid, beforeRow: row.values, afterRow: newValues });
        this.wal.append({ txnId: this.nextTxnId - 1, type: WALRecordType.UPDATE, tableName: stmt.table, rid: oldRid, beforeRow: row.values, afterRow: newValues });
      }
      count++;
    }
    return `${count} row(s) updated`;
  }

  private executeDelete(stmt: { table: string; where?: any }): string {
    const schema = this.catalog.getTable(stmt.table);
    if (!schema) throw new Error(`Table '${stmt.table}' not found`);
    const heapTable = this.catalog.getHeapTable(stmt.table);
    if (!heapTable) throw new Error(`Heap table '${stmt.table}' not found`);

    const rows = heapTable.scan();
    let count = 0;

    for (const { rid, row } of rows) {
      if (stmt.where) {
        const ctx = createRowContext(schema.columns, row.values);
        if (!evaluate(stmt.where, ctx)) continue;
      }

      const indexes = this.catalog.getIndexesForTable(stmt.table);
      for (const index of indexes) {
        const colIdx = index.columns.map(cn => schema.columns.findIndex(c => c.name === cn));
        const key = this.makeCompositeKey(row, colIdx);
        const tree = new BPlusTree(index.rootPage, this.bufferPool, index.unique);
        tree.delete(key, rid);
      }

      heapTable.delete(rid);

      const txn = this.getCurrentTxn();
      if (txn) {
        txn.deletes.push({ tableName: stmt.table, rid, row: row.values });
        this.wal.append({ txnId: this.nextTxnId - 1, type: WALRecordType.DELETE, tableName: stmt.table, rid, beforeRow: row.values });
      }
      count++;
    }
    return `${count} row(s) deleted`;
  }

  private executeBegin(): string {
    const txnId = this.nextTxnId++;
    this.activeTxn.set(txnId, { inserts: [], deletes: [], updates: [] });
    this.wal.append({ txnId, type: WALRecordType.BEGIN });
    return `Transaction ${txnId} started`;
  }

  private executeCommit(): string {
    const txnId = this.nextTxnId - 1;
    const txn = this.activeTxn.get(txnId);
    if (!txn) return "No active transaction";
    this.wal.append({ txnId, type: WALRecordType.COMMIT });
    this.wal.flush();
    this.activeTxn.delete(txnId);
    return `Transaction ${txnId} committed`;
  }

  private executeRollback(): string {
    const txnId = this.nextTxnId - 1;
    const txn = this.activeTxn.get(txnId);
    if (!txn) return "No active transaction";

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
          const tree = new BPlusTree(index.rootPage, this.bufferPool, index.unique);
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
          const tree = new BPlusTree(index.rootPage, this.bufferPool, index.unique);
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
          const tree = new BPlusTree(index.rootPage, this.bufferPool, index.unique);
          tree.insert(key, newRid);
        }
      }
    }

    this.wal.append({ txnId, type: WALRecordType.ROLLBACK });
    this.activeTxn.delete(txnId);
    return `Transaction ${txnId} rolled back`;
  }

  private getCurrentTxn(): TxnState | null {
    return this.activeTxn.get(this.nextTxnId - 1) || null;
  }

  close(): void {
    this.catalog.save();
    this.bufferPool.flushAllPages();
    this.bufferPool.close();
  }
}

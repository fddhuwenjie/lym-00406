import { DataType } from "../sql/ast";

export { DataType };

export interface ColumnDef {
  name: string;
  dataType: DataType;
  primaryKey: boolean;
  notNull: boolean;
  unique: boolean;
  varcharLen: number;
}

export interface TableSchema {
  name: string;
  columns: ColumnDef[];
  primaryKeyColumn?: string;
  firstPage: number;
  pageCount: number;
}

export interface IndexInfo {
  name: string;
  tableName: string;
  columns: string[];
  unique: boolean;
  rootPage: number;
}

export interface ColumnStats {
  ndv: number;
  nullCount: number;
  minValue?: any;
  maxValue?: any;
}

export interface TableStats {
  rowCount: number;
  columnStats: Map<string, ColumnStats>;
}

export type PlanNodeType = 
  | "seq_scan" 
  | "index_scan" 
  | "nested_loop_join" 
  | "hash_join"
  | "filter" 
  | "aggregate" 
  | "sort" 
  | "limit" 
  | "derived_table"
  | "subquery"
  | "result";

export interface QueryPlanNode {
  type: PlanNodeType;
  tableName?: string;
  indexName?: string;
  estimatedRows: number;
  condition?: string;
  joinType?: string;
  joinCondition?: string;
  children: QueryPlanNode[];
}

export interface RID {
  pageId: number;
  slotId: number;
}

export interface Row {
  values: any[];
}

export function serializeRow(row: Row, columns: ColumnDef[]): Buffer {
  const parts: Buffer[] = [];
  const nullBitmap = Buffer.alloc(Math.ceil(columns.length / 8));
  for (let i = 0; i < columns.length; i++) {
    if (row.values[i] === null || row.values[i] === undefined) {
      nullBitmap[Math.floor(i / 8)] |= (1 << (i % 8));
    }
  }
  parts.push(nullBitmap);
  for (let i = 0; i < columns.length; i++) {
    const val = row.values[i];
    if (val === null || val === undefined) continue;
    switch (columns[i].dataType) {
      case "INT": {
        const buf = Buffer.alloc(4);
        buf.writeInt32BE(val, 0);
        parts.push(buf);
        break;
      }
      case "FLOAT":
      case "DOUBLE": {
        const buf = Buffer.alloc(8);
        buf.writeDoubleBE(val, 0);
        parts.push(buf);
        break;
      }
      case "VARCHAR":
      case "TEXT": {
        const str = String(val);
        const strBuf = Buffer.from(str, "utf8");
        const lenBuf = Buffer.alloc(2);
        lenBuf.writeUInt16BE(strBuf.length, 0);
        parts.push(lenBuf);
        parts.push(strBuf);
        break;
      }
      case "BOOLEAN": {
        const buf = Buffer.alloc(1);
        buf.writeUInt8(val ? 1 : 0, 0);
        parts.push(buf);
        break;
      }
    }
  }
  return Buffer.concat(parts);
}

export function deserializeRow(data: Buffer, offset: number, columns: ColumnDef[]): { row: Row; bytesRead: number } {
  let pos = offset;
  const nullBitmapSize = Math.ceil(columns.length / 8);
  const nullBitmap = data.subarray(pos, pos + nullBitmapSize);
  pos += nullBitmapSize;
  const values: any[] = [];
  for (let i = 0; i < columns.length; i++) {
    const isNull = (nullBitmap[Math.floor(i / 8)] >> (i % 8)) & 1;
    if (isNull) {
      values.push(null);
      continue;
    }
    switch (columns[i].dataType) {
      case "INT": {
        values.push(data.readInt32BE(pos));
        pos += 4;
        break;
      }
      case "FLOAT":
      case "DOUBLE": {
        values.push(data.readDoubleBE(pos));
        pos += 8;
        break;
      }
      case "VARCHAR":
      case "TEXT": {
        const len = data.readUInt16BE(pos);
        pos += 2;
        values.push(data.subarray(pos, pos + len).toString("utf8"));
        pos += len;
        break;
      }
      case "BOOLEAN": {
        values.push(data.readUInt8(pos) === 1);
        pos += 1;
        break;
      }
    }
  }
  return { row: { values }, bytesRead: pos - offset };
}

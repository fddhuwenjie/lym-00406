"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.serializeRow = serializeRow;
exports.deserializeRow = deserializeRow;
function serializeRow(row, columns) {
    const parts = [];
    const nullBitmap = Buffer.alloc(Math.ceil(columns.length / 8));
    for (let i = 0; i < columns.length; i++) {
        if (row.values[i] === null || row.values[i] === undefined) {
            nullBitmap[Math.floor(i / 8)] |= (1 << (i % 8));
        }
    }
    parts.push(nullBitmap);
    for (let i = 0; i < columns.length; i++) {
        const val = row.values[i];
        if (val === null || val === undefined)
            continue;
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
function deserializeRow(data, offset, columns) {
    let pos = offset;
    const nullBitmapSize = Math.ceil(columns.length / 8);
    const nullBitmap = data.subarray(pos, pos + nullBitmapSize);
    pos += nullBitmapSize;
    const values = [];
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
//# sourceMappingURL=types.js.map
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
const disk_manager_1 = require("./storage/disk_manager");
const buffer_pool_1 = require("./storage/buffer_pool");
const heap_table_1 = require("./catalog/heap_table");
const types_1 = require("./catalog/types");
const fs = __importStar(require("fs"));
const TEST_FILE = './test_heap.db';
function cleanup() {
    if (fs.existsSync(TEST_FILE)) {
        fs.unlinkSync(TEST_FILE);
    }
}
async function main() {
    console.log('Heap table test starting...');
    cleanup();
    const diskManager = new disk_manager_1.DiskManager(TEST_FILE);
    const bufferPool = new buffer_pool_1.BufferPool(diskManager);
    const firstPage = bufferPool.newPage();
    const firstPageId = firstPage.pageId;
    bufferPool.unpinPage(firstPageId, true);
    const columns = [
        { name: 'id', type: types_1.DataType.INT, nullable: false },
        { name: 'name', type: types_1.DataType.VARCHAR, length: 100, nullable: false },
        { name: 'age', type: types_1.DataType.INT, nullable: true },
    ];
    console.log('Creating heap table...');
    const heap = new heap_table_1.HeapTable(bufferPool, firstPageId, columns);
    console.log('  OK');
    console.log('Inserting 10 rows...');
    for (let i = 1; i <= 10; i++) {
        console.log(`  Inserting row ${i}...`);
        const row = {
            id: i,
            name: `User ${i}`,
            age: 20 + i,
        };
        const result = heap.insert(row);
        console.log(`    pageId=${result.pageId}, slotNum=${result.slotNum}`);
    }
    console.log('Scanning all rows...');
    const rows = heap.scan();
    console.log(`  Found ${rows.length} rows:`);
    for (const row of rows) {
        console.log(`    ${JSON.stringify(row)}`);
    }
    console.log('\nHeap table test done!');
    bufferPool.flushAllPages();
    diskManager.close();
    cleanup();
}
main().catch(err => {
    console.error('Error:', err);
    console.error(err.stack);
    process.exit(1);
});
//# sourceMappingURL=test_heap.js.map
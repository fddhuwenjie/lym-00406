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
const bplus_tree_1 = require("./index/bplus_tree");
const fs = __importStar(require("fs"));
const TEST_FILE = './test_btree2.db';
function cleanup() {
    if (fs.existsSync(TEST_FILE)) {
        fs.unlinkSync(TEST_FILE);
    }
}
async function main() {
    console.log('B+ Tree test 2 starting...');
    cleanup();
    const diskManager = new disk_manager_1.DiskManager(TEST_FILE);
    const bufferPool = new buffer_pool_1.BufferPool(diskManager);
    console.log('Creating B+ tree...');
    const tree = bplus_tree_1.BPlusTree.create(bufferPool);
    console.log('  OK');
    console.log('Inserting 5 numeric string keys (with \\x00NUM prefix)...');
    for (let i = 1; i <= 5; i++) {
        const key = '\x00NUM:' + i.toString().padStart(20, '0');
        console.log(`  Inserting key ${i} (len=${key.length})...`);
        tree.insert(key, i * 100);
        console.log(`    OK`);
    }
    console.log('Searching for key 3...');
    const key3 = '\x00NUM:' + '3'.padStart(20, '0');
    const val = tree.search(key3);
    console.log(`  Result: ${val}`);
    console.log('Scanning all...');
    const all = tree.scanAll();
    console.log(`  Found ${all.length} entries`);
    console.log('\nB+ Tree test 2 done!');
    bufferPool.flushAllPages();
    diskManager.close();
    cleanup();
}
main().catch(err => {
    console.error('Error:', err);
    console.error(err.stack);
    process.exit(1);
});
//# sourceMappingURL=test_btree2.js.map
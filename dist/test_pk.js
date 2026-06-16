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
const database_1 = require("./database");
const fs = __importStar(require("fs"));
const TEST_DB = './test_pk.db';
function cleanup() {
    if (fs.existsSync(TEST_DB)) {
        fs.unlinkSync(TEST_DB);
    }
}
async function main() {
    console.log('Primary key test starting...');
    cleanup();
    const db = new database_1.Database(TEST_DB);
    console.log('Test 1: CREATE TABLE with PRIMARY KEY');
    db.execute(`CREATE TABLE users (id INT PRIMARY KEY, name VARCHAR(100), age INT)`);
    console.log('  OK - table created');
    console.log('  Table def:', JSON.stringify(db.getCatalog().getTable('users'), null, 2));
    console.log('Test 2: INSERT 1 row');
    const result = db.execute(`INSERT INTO users VALUES (1, 'Alice', 30)`);
    console.log(`  OK - ${result.affectedRows} row inserted`);
    console.log('Test 3: SELECT by id');
    const selResult = db.execute(`SELECT * FROM users WHERE id = 1`);
    console.log(`  OK - ${selResult.rows?.length} rows`);
    if (selResult.rows) {
        console.log('  Data:', JSON.stringify(selResult.rows[0]));
    }
    console.log('\nPrimary key test done!');
    db.close();
    cleanup();
}
main().catch(err => {
    console.error('Error:', err);
    console.error(err.stack);
    process.exit(1);
});
//# sourceMappingURL=test_pk.js.map
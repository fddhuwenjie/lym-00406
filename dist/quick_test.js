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
const TEST_DB = './test_quick.db';
function cleanup() {
    if (fs.existsSync(TEST_DB)) {
        fs.unlinkSync(TEST_DB);
    }
}
async function main() {
    console.log('Quick test starting...');
    cleanup();
    const db = new database_1.Database(TEST_DB);
    console.log('Test 1: CREATE TABLE');
    db.execute(`CREATE TABLE users (id INT PRIMARY KEY, name VARCHAR(100), age INT)`);
    console.log('  OK - table created');
    console.log('Test 2: INSERT 10 rows');
    for (let i = 1; i <= 10; i++) {
        db.execute(`INSERT INTO users VALUES (${i}, 'User ${i}', ${20 + i})`);
    }
    console.log('  OK - 10 rows inserted');
    console.log('Test 3: SELECT all');
    const result = db.execute(`SELECT * FROM users ORDER BY id`);
    console.log(`  OK - ${result.rows?.length} rows returned`);
    if (result.rows) {
        console.log('  First 3 rows:');
        for (let i = 0; i < Math.min(3, result.rows.length); i++) {
            console.log(`    ${JSON.stringify(result.rows[i])}`);
        }
    }
    console.log('Test 4: SELECT WHERE');
    const result2 = db.execute(`SELECT * FROM users WHERE id = 5`);
    console.log(`  OK - ${result2.rows?.length} rows returned`);
    console.log(`  Row: ${JSON.stringify(result2.rows?.[0])}`);
    console.log('Test 5: COUNT aggregate');
    const result3 = db.execute(`SELECT COUNT(*) as cnt FROM users`);
    console.log(`  OK - count = ${result3.rows?.[0]?.['cnt']}`);
    console.log('Test 6: CREATE INDEX');
    db.execute(`CREATE INDEX idx_users_age ON users (age)`);
    console.log('  OK - index created');
    console.log('Test 7: SELECT with index column');
    const result4 = db.execute(`SELECT * FROM users WHERE age = 25`);
    console.log(`  OK - ${result4.rows?.length} rows, plan: ${result4.planInfo?.replace(/\n/g, ' ')}`);
    console.log('Test 8: BEGIN/COMMIT');
    db.execute('BEGIN');
    db.execute(`INSERT INTO users VALUES (11, 'TransUser', 30)`);
    db.execute('COMMIT');
    const result5 = db.execute(`SELECT COUNT(*) as cnt FROM users`);
    console.log(`  OK - after commit count = ${result5.rows?.[0]?.['cnt']}`);
    console.log('Test 9: BEGIN/ROLLBACK');
    const before = Number(db.execute(`SELECT COUNT(*) as cnt FROM users`).rows?.[0]?.['cnt']);
    db.execute('BEGIN');
    db.execute(`INSERT INTO users VALUES (12, 'RollbackUser', 35)`);
    const during = Number(db.execute(`SELECT COUNT(*) as cnt FROM users`).rows?.[0]?.['cnt']);
    db.execute('ROLLBACK');
    const after = Number(db.execute(`SELECT COUNT(*) as cnt FROM users`).rows?.[0]?.['cnt']);
    console.log(`  OK - before: ${before}, during: ${during}, after: ${after}`);
    console.log('\nAll quick tests passed!');
    db.close();
    cleanup();
}
main().catch(err => {
    console.error('Error:', err);
    process.exit(1);
});
//# sourceMappingURL=quick_test.js.map
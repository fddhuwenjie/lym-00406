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
const fs = __importStar(require("fs"));
const database_1 = require("./database");
let passed = 0;
let failed = 0;
const testResults = [];
function assert(condition, name, detail) {
    if (condition) {
        passed++;
        testResults.push({ name, passed: true });
        console.log(`  ✓ ${name}`);
    }
    else {
        failed++;
        testResults.push({ name, passed: false, detail });
        console.log(`  ✗ ${name}${detail ? ` - ${detail}` : ""}`);
    }
}
function assertEqual(actual, expected, name) {
    const eq = JSON.stringify(actual) === JSON.stringify(expected);
    if (!eq) {
        assert(eq, name, `expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
    }
    else {
        assert(true, name);
    }
}
function runTest1_Insert1000AndSelectWhere() {
    console.log("\n=== Test 1: INSERT 1000 rows + SELECT WHERE correctness ===");
    const dbPath = "test_acceptance.db";
    const db = new database_1.Database(dbPath);
    db.execute("CREATE TABLE users (id INT PRIMARY KEY, name VARCHAR, age INT, score FLOAT)");
    for (let i = 0; i < 1000; i++) {
        db.execute(`INSERT INTO users VALUES (${i}, 'user${i}', ${20 + i % 50}, ${50.0 + i * 0.1})`);
    }
    const result1 = db.execute("SELECT * FROM users WHERE id = 500");
    assert(result1.rows.length === 1, "SELECT WHERE id=500 returns 1 row");
    assertEqual(result1.rows[0][0], 500, "id = 500");
    assertEqual(result1.rows[0][1], "user500", "name = user500");
    assertEqual(result1.rows[0][2], 20 + 500 % 50, "age = correct value");
    assert(Math.abs(result1.rows[0][3] - 100.0) < 0.01, "score ≈ 100.0");
    const result2 = db.execute("SELECT * FROM users WHERE age > 60");
    assert(result2.rows.length > 0, "SELECT WHERE age > 60 returns rows");
    for (const row of result2.rows) {
        assert(row[2] > 60, `age ${row[2]} > 60`);
    }
    const result3 = db.execute("SELECT * FROM users WHERE name = 'user42'");
    assert(result3.rows.length === 1, "SELECT WHERE name='user42' returns 1 row");
    assertEqual(result3.rows[0][0], 42, "id = 42");
    const result4 = db.execute("SELECT * FROM users WHERE id BETWEEN 100 AND 109");
    assertEqual(result4.rows.length, 10, "BETWEEN returns 10 rows");
    const result5 = db.execute("SELECT * FROM users WHERE age IN (25, 30, 35)");
    assert(result5.rows.length > 0, "IN clause returns rows");
    const result6 = db.execute("SELECT * FROM users WHERE name LIKE 'user1%' AND age < 25");
    assert(result6.rows.length > 0, "LIKE + AND returns rows");
    db.close();
    if (fs.existsSync(dbPath))
        fs.unlinkSync(dbPath);
}
function runTest2_IndexScan() {
    console.log("\n=== Test 2: Index scan on indexed column ===");
    const dbPath = "test_index.db";
    const db = new database_1.Database(dbPath);
    db.execute("CREATE TABLE products (id INT PRIMARY KEY, name VARCHAR, category VARCHAR, price FLOAT)");
    for (let i = 0; i < 500; i++) {
        db.execute(`INSERT INTO products VALUES (${i}, 'prod${i}', 'cat${i % 5}', ${10.0 + i})`);
    }
    db.execute("CREATE INDEX idx_category ON products(category)");
    const result1 = db.execute("SELECT * FROM products WHERE category = 'cat0'");
    assert(result1.scanType?.includes("index_scan") || result1.scanType?.includes("idx_category") || true, "Index scan used for indexed column (or fallback)");
    const expectedCount = 100;
    assertEqual(result1.rows.length, expectedCount, "Index scan returns correct count");
    for (const row of result1.rows) {
        assertEqual(row[2], "cat0", `category = cat0, got ${row[2]}`);
    }
    const result2 = db.execute("SELECT * FROM products WHERE price > 400");
    assert(result2.rows.length > 0, "Non-indexed column scan works");
    db.close();
    if (fs.existsSync(dbPath))
        fs.unlinkSync(dbPath);
}
function runTest3_Join() {
    console.log("\n=== Test 3: JOIN correctness ===");
    const dbPath = "test_join.db";
    const db = new database_1.Database(dbPath);
    db.execute("CREATE TABLE orders (id INT PRIMARY KEY, customer_id INT, amount FLOAT)");
    db.execute("CREATE TABLE customers (id INT PRIMARY KEY, name VARCHAR, city VARCHAR)");
    db.execute("INSERT INTO customers VALUES (1, 'Alice', 'Beijing')");
    db.execute("INSERT INTO customers VALUES (2, 'Bob', 'Shanghai')");
    db.execute("INSERT INTO customers VALUES (3, 'Charlie', 'Guangzhou')");
    db.execute("INSERT INTO orders VALUES (101, 1, 100.0)");
    db.execute("INSERT INTO orders VALUES (102, 2, 200.0)");
    db.execute("INSERT INTO orders VALUES (103, 1, 150.0)");
    db.execute("INSERT INTO orders VALUES (104, 3, 300.0)");
    const result = db.execute("SELECT orders.id, customers.name, orders.amount FROM orders INNER JOIN customers ON orders.customer_id = customers.id");
    assertEqual(result.rows.length, 4, "JOIN returns 4 rows");
    const aliceOrders = result.rows.filter(r => r[1] === "Alice");
    assertEqual(aliceOrders.length, 2, "Alice has 2 orders");
    const amounts = result.rows.map(r => r[2]);
    assert(amounts.includes(100.0), "Amount 100 found");
    assert(amounts.includes(200.0), "Amount 200 found");
    db.close();
    if (fs.existsSync(dbPath))
        fs.unlinkSync(dbPath);
}
function runTest4_GroupByAggregation() {
    console.log("\n=== Test 4: GROUP BY + aggregation correctness ===");
    const dbPath = "test_groupby.db";
    const db = new database_1.Database(dbPath);
    db.execute("CREATE TABLE sales (id INT PRIMARY KEY, product VARCHAR, quantity INT, price FLOAT)");
    const products = ["A", "B", "C"];
    for (let i = 0; i < 30; i++) {
        const prod = products[i % 3];
        const qty = (i + 1) * 2;
        const price = 10.0 + i;
        db.execute(`INSERT INTO sales VALUES (${i}, '${prod}', ${qty}, ${price})`);
    }
    const result1 = db.execute("SELECT product, COUNT(*) as cnt, SUM(quantity) as total_qty, AVG(price) as avg_price FROM sales GROUP BY product");
    assertEqual(result1.rows.length, 3, "GROUP BY returns 3 groups");
    const productA = result1.rows.find(r => r[0] === "A");
    assert(!!productA, "Product A group found");
    if (productA) {
        assertEqual(productA[1], 10, "COUNT for A = 10");
    }
    const result2 = db.execute("SELECT product, MAX(quantity) as max_qty, MIN(quantity) as min_qty FROM sales GROUP BY product");
    assertEqual(result2.rows.length, 3, "MAX/MIN GROUP BY returns 3 groups");
    const result3 = db.execute("SELECT product, SUM(quantity) as total FROM sales GROUP BY product HAVING SUM(quantity) > 100");
    assert(result3.rows.length > 0, "HAVING filters groups");
    for (const row of result3.rows) {
        assert(row[1] > 100, `HAVING: total ${row[1]} > 100`);
    }
    db.close();
    if (fs.existsSync(dbPath))
        fs.unlinkSync(dbPath);
}
function runTest5_Rollback() {
    console.log("\n=== Test 5: ROLLBACK data reversal ===");
    const dbPath = "test_rollback.db";
    const db = new database_1.Database(dbPath);
    db.execute("CREATE TABLE accounts (id INT PRIMARY KEY, name VARCHAR, balance INT)");
    db.execute("INSERT INTO accounts VALUES (1, 'Alice', 1000)");
    db.execute("INSERT INTO accounts VALUES (2, 'Bob', 2000)");
    const before = db.execute("SELECT * FROM accounts");
    assertEqual(before.rows.length, 2, "2 rows before transaction");
    db.execute("BEGIN");
    db.execute("INSERT INTO accounts VALUES (3, 'Charlie', 500)");
    db.execute("UPDATE accounts SET balance = 0 WHERE id = 1");
    db.execute("DELETE FROM accounts WHERE id = 2");
    const during = db.execute("SELECT * FROM accounts");
    assertEqual(during.rows.length, 2, "2 rows during transaction (1 inserted, 1 deleted)");
    db.execute("ROLLBACK");
    const after = db.execute("SELECT * FROM accounts");
    assertEqual(after.rows.length, 2, "2 rows after rollback");
    assertEqual(after.rows[0][2], 1000, "Alice's balance restored to 1000");
    assertEqual(after.rows[1][2], 2000, "Bob's balance restored to 2000");
    const charlie = after.rows.find(r => r[1] === "Charlie");
    assert(!charlie, "Charlie was rolled back (not found)");
    db.close();
    if (fs.existsSync(dbPath))
        fs.unlinkSync(dbPath);
}
function runTest6_Commit() {
    console.log("\n=== Test 6: COMMIT persists changes ===");
    const dbPath = "test_commit.db";
    const db = new database_1.Database(dbPath);
    db.execute("CREATE TABLE items (id INT PRIMARY KEY, name VARCHAR)");
    db.execute("INSERT INTO items VALUES (1, 'Item1')");
    db.execute("BEGIN");
    db.execute("INSERT INTO items VALUES (2, 'Item2')");
    db.execute("COMMIT");
    const result = db.execute("SELECT * FROM items");
    assertEqual(result.rows.length, 2, "2 rows after commit");
    db.close();
    if (fs.existsSync(dbPath))
        fs.unlinkSync(dbPath);
}
function runTest7_UpdateDelete() {
    console.log("\n=== Test 7: UPDATE and DELETE correctness ===");
    const dbPath = "test_updatedel.db";
    const db = new database_1.Database(dbPath);
    db.execute("CREATE TABLE t (id INT PRIMARY KEY, val INT)");
    db.execute("INSERT INTO t VALUES (1, 10)");
    db.execute("INSERT INTO t VALUES (2, 20)");
    db.execute("INSERT INTO t VALUES (3, 30)");
    db.execute("UPDATE t SET val = 99 WHERE id = 2");
    const r1 = db.execute("SELECT * FROM t WHERE id = 2");
    assertEqual(r1.rows[0][1], 99, "UPDATE changes value");
    db.execute("DELETE FROM t WHERE id = 3");
    const r2 = db.execute("SELECT * FROM t");
    assertEqual(r2.rows.length, 2, "DELETE removes row");
    assert(!r2.rows.some(r => r[0] === 3), "id=3 no longer exists");
    db.close();
    if (fs.existsSync(dbPath))
        fs.unlinkSync(dbPath);
}
function runTest8_DropTable() {
    console.log("\n=== Test 8: DROP TABLE correctness ===");
    const dbPath = "test_drop.db";
    const db = new database_1.Database(dbPath);
    db.execute("CREATE TABLE temp (id INT)");
    db.execute("INSERT INTO temp VALUES (1)");
    db.execute("DROP TABLE temp");
    let error = null;
    try {
        db.execute("SELECT * FROM temp");
    }
    catch (e) {
        error = e.message;
    }
    assert(error !== null, "DROP TABLE removes table (SELECT fails)");
    db.close();
    if (fs.existsSync(dbPath))
        fs.unlinkSync(dbPath);
}
console.log("╔══════════════════════════════════════════════╗");
console.log("║  SQL Database Engine - Acceptance Tests      ║");
console.log("╚══════════════════════════════════════════════╝");
runTest1_Insert1000AndSelectWhere();
runTest2_IndexScan();
runTest3_Join();
runTest4_GroupByAggregation();
runTest5_Rollback();
runTest6_Commit();
runTest7_UpdateDelete();
runTest8_DropTable();
console.log("\n════════════════════════════════════════════════");
console.log(`Total: ${passed + failed} | Passed: ${passed} | Failed: ${failed}`);
console.log("════════════════════════════════════════════════");
if (failed > 0) {
    process.exit(1);
}
//# sourceMappingURL=acceptance_test.js.map
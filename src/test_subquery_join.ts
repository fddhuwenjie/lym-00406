import { Database } from "./database";
import { Executor } from "./execution/executor";

function runTest(testName: string, db: Database, sql: string, expectedRows?: number): void {
  console.log(`\n=== ${testName} ===`);
  console.log(`SQL: ${sql}`);
  try {
    const result = db.execute(sql);
    if (typeof result === "string") {
      console.log(`Result: ${result}`);
    } else {
      console.log(`Columns: ${result.columns.join(", ")}`);
      console.log(`Rows returned: ${result.rows.length}`);
      for (const row of result.rows) {
        console.log(`  ${row.join(" | ")}`);
      }
      if (result.plan) {
        console.log(`\nQuery Plan:`);
        console.log(`  Estimated rows: ${result.plan.estimatedRows}`);
        console.log(`  Plan type: ${result.plan.type}`);
      }
      if (expectedRows !== undefined && result.rows.length !== expectedRows) {
        console.log(`ERROR: Expected ${expectedRows} rows, got ${result.rows.length}`);
      }
    }
  } catch (e: any) {
    console.log(`ERROR: ${e.message}`);
  }
}

function main(): void {
  const db = new Database("test_subquery_join.db");

  try {
    console.log("Creating tables...");
    
    db.execute(`
      CREATE TABLE customers (
        id INT PRIMARY KEY,
        name VARCHAR,
        age INT,
        city VARCHAR
      )
    `);

    db.execute(`
      CREATE TABLE orders (
        id INT PRIMARY KEY,
        customer_id INT,
        amount FLOAT,
        order_date VARCHAR,
        status VARCHAR
      )
    `);

    db.execute(`
      CREATE TABLE products (
        id INT PRIMARY KEY,
        name VARCHAR,
        price FLOAT,
        category VARCHAR
      )
    `);

    db.execute(`
      CREATE TABLE order_items (
        order_id INT,
        product_id INT,
        quantity INT,
        PRIMARY KEY (order_id, product_id)
      )
    `);

    console.log("\nInserting test data...");

    db.execute(`
      INSERT INTO customers (id, name, age, city) VALUES
      (1, 'Alice', 30, 'New York'),
      (2, 'Bob', 25, 'London'),
      (3, 'Charlie', 35, 'Paris'),
      (4, 'Diana', 28, 'New York'),
      (5, 'Eve', 40, 'Tokyo')
    `);

    db.execute(`
      INSERT INTO orders (id, customer_id, amount, order_date, status) VALUES
      (101, 1, 150.50, '2024-01-15', 'completed'),
      (102, 1, 200.00, '2024-02-20', 'completed'),
      (103, 2, 75.25, '2024-01-10', 'pending'),
      (104, 3, 500.00, '2024-03-05', 'completed'),
      (105, 1, 99.99, '2024-04-01', 'shipped'),
      (106, 4, 125.00, '2024-02-15', 'completed'),
      (107, 5, 300.00, '2024-03-20', 'completed')
    `);

    db.execute(`
      INSERT INTO products (id, name, price, category) VALUES
      (1001, 'Laptop', 999.99, 'Electronics'),
      (1002, 'Mouse', 29.99, 'Electronics'),
      (1003, 'Keyboard', 59.99, 'Electronics'),
      (1004, 'Desk', 199.99, 'Furniture'),
      (1005, 'Chair', 149.99, 'Furniture')
    `);

    db.execute(`
      INSERT INTO order_items (order_id, product_id, quantity) VALUES
      (101, 1001, 1),
      (101, 1002, 2),
      (102, 1003, 1),
      (103, 1002, 1),
      (104, 1004, 2),
      (104, 1005, 2),
      (105, 1003, 1),
      (106, 1002, 3),
      (107, 1001, 1)
    `);

    console.log("\n=== Test 1: Basic SELECT ===");
    runTest("All customers", db, "SELECT * FROM customers");
    runTest("All orders", db, "SELECT * FROM orders");

    console.log("\n=== Test 2: Scalar Subquery ===");
    runTest(
      "Customers with orders above average",
      db,
      `SELECT name, 
              (SELECT AVG(amount) FROM orders WHERE customer_id = customers.id) as avg_order
       FROM customers 
       WHERE (SELECT AVG(amount) FROM orders WHERE customer_id = customers.id) > 100`
    );

    runTest(
      "Customer with highest order amount",
      db,
      `SELECT name 
       FROM customers 
       WHERE id = (SELECT customer_id FROM orders ORDER BY amount DESC LIMIT 1)`
    );

    console.log("\n=== Test 3: IN Subquery ===");
    runTest(
      "Customers who placed orders in 2024-01",
      db,
      `SELECT name, city 
       FROM customers 
       WHERE id IN (SELECT customer_id FROM orders WHERE order_date LIKE '2024-01%')`
    );

    runTest(
      "Products never ordered",
      db,
      `SELECT name, price 
       FROM products 
       WHERE id NOT IN (SELECT product_id FROM order_items)`
    );

    console.log("\n=== Test 4: Derived Table (Subquery in FROM) ===");
    runTest(
      "Customer order summary as derived table",
      db,
      `SELECT c.name, summary.total_orders, summary.total_spent
       FROM customers c
       JOIN (SELECT customer_id, COUNT(*) as total_orders, SUM(amount) as total_spent 
             FROM orders 
             GROUP BY customer_id) summary
         ON c.id = summary.customer_id
       ORDER BY summary.total_spent DESC`
    );

    runTest(
      "Product category stats from derived table",
      db,
      `SELECT stats.category, stats.product_count, stats.avg_price
       FROM (SELECT category, COUNT(*) as product_count, AVG(price) as avg_price 
             FROM products 
             GROUP BY category) stats
       ORDER BY stats.avg_price DESC`
    );

    console.log("\n=== Test 5: Multi-table JOIN ===");
    runTest(
      "Full order details - 4 tables",
      db,
      `SELECT o.id as order_id, 
              c.name as customer_name, 
              p.name as product_name, 
              oi.quantity, 
              o.amount,
              o.status
       FROM orders o
       JOIN customers c ON o.customer_id = c.id
       JOIN order_items oi ON o.id = oi.order_id
       JOIN products p ON oi.product_id = p.id
       ORDER BY o.id`
    );

    console.log("\n=== Test 6: EXPLAIN Command ===");
    runTest(
      "EXPLAIN simple SELECT",
      db,
      "EXPLAIN SELECT * FROM customers WHERE age > 30"
    );

    runTest(
      "EXPLAIN JOIN query",
      db,
      `EXPLAIN SELECT c.name, o.amount 
               FROM customers c 
               JOIN orders o ON c.id = o.customer_id 
               WHERE c.city = 'New York'`
    );

    runTest(
      "EXPLAIN subquery",
      db,
      `EXPLAIN SELECT name 
               FROM customers 
               WHERE id IN (SELECT customer_id FROM orders WHERE amount > 100)`
    );

    runTest(
      "EXPLAIN derived table",
      db,
      `EXPLAIN SELECT c.name, summary.total 
               FROM customers c
               JOIN (SELECT customer_id, COUNT(*) as total 
                     FROM orders GROUP BY customer_id) summary
                 ON c.id = summary.customer_id`
    );

    console.log("\n=== Test 7: Complex Subquery with JOIN ===");
    runTest(
      "Customers who ordered Electronics",
      db,
      `SELECT DISTINCT c.name, c.city
       FROM customers c
       WHERE c.id IN (
         SELECT o.customer_id
         FROM orders o
         JOIN order_items oi ON o.id = oi.order_id
         JOIN products p ON oi.product_id = p.id
         WHERE p.category = 'Electronics'
       )
       ORDER BY c.name`
    );

    runTest(
      "Products with above average price in their category",
      db,
      `SELECT p.name, p.price, p.category
       FROM products p
       WHERE p.price > (
         SELECT AVG(price) 
         FROM products 
         WHERE category = p.category
       )
       ORDER BY p.category, p.price`
    );

    console.log("\n=== Test 8: Statistics Verification ===");
    console.log("Checking table statistics...");
    const catalog = (db as any).catalog;
    const customerStats = catalog.getTableStats("customers");
    const orderStats = catalog.getTableStats("orders");
    const productStats = catalog.getTableStats("products");
    
    console.log(`customers: ${customerStats?.rowCount} rows`);
    console.log(`orders: ${orderStats?.rowCount} rows`);
    console.log(`products: ${productStats?.rowCount} rows`);
    
    if (customerStats) {
      for (const [colName, colStats] of customerStats.columnStats) {
        console.log(`  customers.${colName}: NDV=${colStats.ndv}, nulls=${colStats.nullCount}`);
      }
    }

    console.log("\n=== Test 9: JOIN Order Optimization ===");
    runTest(
      "Large join with optimization",
      db,
      `SELECT c.name, o.amount, p.name as product
       FROM customers c
       JOIN orders o ON c.id = o.customer_id
       JOIN order_items oi ON o.id = oi.order_id
       JOIN products p ON oi.product_id = p.id
       WHERE c.city = 'New York'
         AND o.amount > 100`
    );

    console.log("\n=== Test 10: Nested Subqueries ===");
    runTest(
      "Customers who spent more than average customer",
      db,
      `SELECT name
       FROM customers
       WHERE (SELECT SUM(amount) FROM orders WHERE customer_id = customers.id) > (
         SELECT AVG(total)
         FROM (SELECT SUM(amount) as total 
               FROM orders 
               GROUP BY customer_id) customer_totals
       )`
    );

    console.log("\n=== All Tests Completed ===");

  } finally {
    db.close();
  }
}

main();

/**
 * QuickBite's practice tables, generated inside DuckDB. Everything derives from hash(), so every learner (and the
 * tests) gets exactly the same rows. Dates run from 2026-08-01 to 2026-10-31.
 */
export const SEED_SQL = `
CREATE TABLE customers AS
SELECT i AS customer_id,
  (['Priya','Aarav','Rahul','Meera','Kabir','Ananya','Vikram','Sana','Arjun','Neha','Rohan','Isha','Dev','Tara','Imran','Kavya','Nikhil','Zoya','Varun','Diya'])[1 + (hash(i) % 20)::INT]
    || ' ' || (['Sharma','Patel','Khan','Iyer','Reddy','Das','Mehta','Nair','Singh','Joshi'])[1 + (hash(i * 3) % 10)::INT] AS name,
  CASE WHEN hash(i * 5) % 10 = 0 THEN NULL ELSE 'user' || i || '@example.com' END AS email,
  (['Pune','Delhi','Mumbai','Bengaluru','Chennai','Hyderabad'])[1 + (hash(i * 7) % 6)::INT] AS city,
  DATE '2026-02-01' + (hash(i * 11) % 180)::INT AS signup_date
FROM range(1, 301) t(i);
UPDATE customers SET name = 'Priya Sharma', city = 'Pune', email = 'priya@example.com' WHERE customer_id = 1;

CREATE TABLE products (product_id INTEGER, name VARCHAR, category VARCHAR, price DECIMAL(10,2));
INSERT INTO products VALUES
  (1,'Paneer wrap','Wraps',249),(2,'Chicken wrap','Wraps',279),(3,'Falafel wrap','Wraps',229),(4,'Egg wrap','Wraps',199),
  (5,'Veg biryani','Biryani',320),(6,'Chicken biryani','Biryani',380),(7,'Mutton biryani','Biryani',460),(8,'Egg biryani','Biryani',300),
  (9,'Masala dosa','Dosa',150),(10,'Plain dosa','Dosa',110),(11,'Rava dosa','Dosa',170),(12,'Cheese dosa','Dosa',190),
  (13,'Margherita','Pizza',349),(14,'Farmhouse','Pizza',429),(15,'Paneer tikka pizza','Pizza',459),(16,'Pepperoni','Pizza',499),
  (17,'Mango lassi','Drinks',150),(18,'Cold coffee','Drinks',180),(19,'Masala chai','Drinks',60),(20,'Lime soda','Drinks',90),
  (21,'Gulab jamun','Desserts',120),(22,'Brownie','Desserts',160),(23,'Kulfi','Desserts',100),(24,'Rasmalai','Desserts',140);

CREATE TABLE orders AS
SELECT 9000 + i AS order_id,
  1 + (hash(i * 13) % 280)::INT AS customer_id,
  DATE '2026-08-01' + (hash(i * 17) % 92)::INT AS order_date,
  CAST(NULL AS DECIMAL(10,2)) AS total_amount,
  (['delivered','delivered','delivered','delivered','delivered','delivered','delivered','cancelled','refunded','delivered'])[1 + (hash(i * 19) % 10)::INT] AS status
FROM range(1, 6001) t(i);
UPDATE orders SET customer_id = 1, order_date = DATE '2026-10-08', status = 'delivered' WHERE order_id = 9137;

CREATE TABLE order_items AS
SELECT (row_number() OVER (ORDER BY o.order_id, n))::INT AS item_id, o.order_id,
  1 + (hash(o.order_id * 31 + n) % 24)::INT AS product_id,
  1 + (hash(o.order_id * 37 + n) % 3)::INT AS quantity,
  CAST(0 AS DECIMAL(10,2)) AS unit_price
FROM orders o, range(1, 5) t(n)
WHERE n <= 1 + (hash(o.order_id) % 4)::INT;
UPDATE order_items SET unit_price = p.price FROM products p WHERE p.product_id = order_items.product_id;
UPDATE orders SET total_amount = s.total
FROM (SELECT order_id, SUM(quantity * unit_price) AS total FROM order_items GROUP BY order_id) s
WHERE s.order_id = orders.order_id AND hash(orders.order_id * 41) % 33 <> 0;

CREATE TABLE user_logins AS
SELECT u::INT AS user_id, DATE '2026-08-01' + d::INT AS login_date
FROM range(1, 301) a(u), range(0, 92) b(d)
WHERE d >= (hash(u * 43) % 60)::INT AND (d = (hash(u * 43) % 60)::INT OR hash(u * 1000 + d) % 6 = 0);

CREATE TABLE events AS
WITH base AS (
  SELECT i::INT AS event_id,
    1 + (hash(i * 47) % 300)::INT AS user_id,
    (['view','search','add_to_cart','checkout'])[1 + (hash(i * 53) % 4)::INT] AS event_type,
    TIMESTAMP '2026-10-01 00:00:00' + to_seconds((hash(i * 59) % 2592000)::BIGINT) AS event_time
  FROM range(1, 4001) t(i)
)
SELECT * FROM base
UNION ALL
SELECT 4000 + event_id, user_id, event_type, event_time FROM base WHERE hash(event_id * 61) % 12 = 0;
`;

export const TABLES: { name: string; about: string; columns: string[] }[] = [
  { name: "customers", about: "One row per customer. Some never ordered; some have no email.", columns: ["customer_id", "name", "email", "city", "signup_date"] },
  { name: "orders", about: "One row per order. total_amount is NULL for a few.", columns: ["order_id", "customer_id", "order_date", "total_amount", "status"] },
  { name: "order_items", about: "One row per item in an order.", columns: ["item_id", "order_id", "product_id", "quantity", "unit_price"] },
  { name: "products", about: "The menu.", columns: ["product_id", "name", "category", "price"] },
  { name: "user_logins", about: "One row per user per day they opened the app.", columns: ["user_id", "login_date"] },
  { name: "events", about: "App events. Some were sent twice, on purpose.", columns: ["event_id", "user_id", "event_type", "event_time"] },
];

-- Additive v2.1 migration. Existing product IDs and historical orders stay intact.
CREATE TABLE IF NOT EXISTS product_details (
 id TEXT PRIMARY KEY, name TEXT NOT NULL, category TEXT NOT NULL, description TEXT NOT NULL,
 plant INTEGER NOT NULL CHECK(plant IN (0,1)), photo_base64 TEXT, photo_changed INTEGER NOT NULL DEFAULT 0,
 archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0,1))
);
CREATE TABLE IF NOT EXISTS inventory (
 id TEXT PRIMARY KEY, quantity INTEGER CHECK(quantity IS NULL OR quantity>=0),
 reorder_level INTEGER NOT NULL DEFAULT 5 CHECK(reorder_level>=0)
);
CREATE TABLE IF NOT EXISTS staff_accounts (
 id TEXT PRIMARY KEY, email TEXT NOT NULL COLLATE NOCASE UNIQUE, name TEXT NOT NULL,
 role TEXT NOT NULL CHECK(role IN ('manager','cashier','kitchen')),
 salt TEXT NOT NULL, password_hash TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS customers (
 id TEXT PRIMARY KEY, email TEXT NOT NULL COLLATE NOCASE UNIQUE, name TEXT NOT NULL,
 phone TEXT NOT NULL, salt TEXT NOT NULL, password_hash TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS auth_sessions (
 token_hash TEXT PRIMARY KEY, account_id TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('staff','customer','owner')),
 expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS auth_sessions_expires_idx ON auth_sessions(expires);
CREATE TABLE IF NOT EXISTS auth_limits (
 key TEXT PRIMARY KEY, count INTEGER NOT NULL, expires INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS cafe_tables (
 number INTEGER PRIMARY KEY CHECK(number BETWEEN 1 AND 12), active INTEGER NOT NULL DEFAULT 1
);
INSERT OR IGNORE INTO cafe_tables(number) VALUES (1),(2),(3),(4),(5),(6),(7),(8),(9),(10),(11),(12);
CREATE TABLE IF NOT EXISTS order_context (
 ref TEXT PRIMARY KEY REFERENCES orders(ref), customer_id TEXT REFERENCES customers(id),
 table_number INTEGER REFERENCES cafe_tables(number)
);
CREATE INDEX IF NOT EXISTS order_context_customer_idx ON order_context(customer_id);
CREATE TABLE IF NOT EXISTS allocated_stock (
 ref TEXT NOT NULL REFERENCES orders(ref), product_id TEXT NOT NULL, quantity INTEGER NOT NULL,
 PRIMARY KEY(ref,product_id)
);
CREATE TABLE IF NOT EXISTS bills (
 ref TEXT PRIMARY KEY REFERENCES orders(ref),
 subtotal INTEGER NOT NULL, discount INTEGER NOT NULL DEFAULT 0, tax_rate INTEGER NOT NULL DEFAULT 0,
 tax INTEGER NOT NULL DEFAULT 0, total INTEGER NOT NULL, payment_method TEXT,
 paid_at TEXT, updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
-- Reserving stock and writing the order happen in the same SQLite transaction.
CREATE TRIGGER IF NOT EXISTS reserve_order_stock AFTER INSERT ON orders
BEGIN
 SELECT CASE WHEN EXISTS (
   SELECT 1 FROM json_each(NEW.items) j
   LEFT JOIN inventory i ON i.id=json_extract(j.value,'$.id')
   LEFT JOIN product_details p ON p.id=json_extract(j.value,'$.id')
   LEFT JOIN menu_overrides m ON m.id=json_extract(j.value,'$.id')
   WHERE (i.quantity IS NOT NULL AND i.quantity<json_extract(j.value,'$.quantity'))
     OR p.archived=1 OR m.available=0
 ) THEN RAISE(ABORT,'stock_unavailable') END;
 INSERT INTO allocated_stock(ref,product_id,quantity)
 SELECT NEW.ref,i.id,json_extract(j.value,'$.quantity')
 FROM json_each(NEW.items) j JOIN inventory i ON i.id=json_extract(j.value,'$.id')
 WHERE i.quantity IS NOT NULL;
 UPDATE inventory SET quantity=quantity-(SELECT quantity FROM allocated_stock a WHERE a.ref=NEW.ref AND a.product_id=inventory.id)
 WHERE id IN (SELECT product_id FROM allocated_stock WHERE ref=NEW.ref);
END;
CREATE TRIGGER IF NOT EXISTS restore_cancelled_stock AFTER UPDATE OF status ON orders
WHEN NEW.status='Cancelled' AND OLD.status!='Cancelled'
BEGIN
 UPDATE inventory SET quantity=quantity+(SELECT quantity FROM allocated_stock a WHERE a.ref=NEW.ref AND a.product_id=inventory.id)
 WHERE quantity IS NOT NULL AND id IN (SELECT product_id FROM allocated_stock WHERE ref=NEW.ref);
 DELETE FROM allocated_stock WHERE ref=NEW.ref;
END;
CREATE TRIGGER IF NOT EXISTS forbid_cancelled_reopen BEFORE UPDATE OF status ON orders
WHEN OLD.status='Cancelled' AND NEW.status!='Cancelled'
BEGIN
 SELECT RAISE(ABORT,'cancelled_order');
END;
CREATE TRIGGER IF NOT EXISTS forbid_paid_cancel BEFORE UPDATE OF status ON orders
WHEN NEW.status='Cancelled' AND EXISTS (SELECT 1 FROM bills WHERE ref=NEW.ref AND paid_at IS NOT NULL)
BEGIN
 SELECT RAISE(ABORT,'paid_order');
END;
CREATE TRIGGER IF NOT EXISTS table_order_active BEFORE INSERT ON order_context
WHEN NEW.table_number IS NOT NULL AND NOT EXISTS(SELECT 1 FROM cafe_tables WHERE number=NEW.table_number AND active=1)
BEGIN
 SELECT RAISE(ABORT,'table_inactive');
END;
CREATE TRIGGER IF NOT EXISTS no_bill_cancelled BEFORE INSERT ON bills
WHEN EXISTS (SELECT 1 FROM orders WHERE ref=NEW.ref AND status='Cancelled')
BEGIN
 SELECT RAISE(ABORT,'cancelled_order');
END;
-- Completed orders are terminal; paid orders must be handled manually, never silently refunded.
CREATE TRIGGER IF NOT EXISTS forbid_completed_reopen BEFORE UPDATE OF status ON orders
WHEN OLD.status='Completed' AND NEW.status!='Completed'
BEGIN
 SELECT RAISE(ABORT,'completed_order');
END;
-- Do not switch off tracking while there are open reservations of that stock.
CREATE TRIGGER IF NOT EXISTS protect_allocated_inventory BEFORE UPDATE OF quantity ON inventory
WHEN OLD.quantity IS NOT NULL AND NEW.quantity IS NULL AND EXISTS(
 SELECT 1 FROM allocated_stock a JOIN orders o ON a.ref=o.ref
 WHERE a.product_id=OLD.id AND o.status NOT IN ('Completed','Cancelled')
)
BEGIN
 SELECT RAISE(ABORT,'stock_allocated');
END;

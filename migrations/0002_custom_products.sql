CREATE TABLE IF NOT EXISTS custom_products (
 id TEXT PRIMARY KEY,
 name TEXT NOT NULL COLLATE NOCASE UNIQUE,
 category TEXT NOT NULL,
 description TEXT NOT NULL,
 price INTEGER NOT NULL CHECK(price BETWEEN 1 AND 10000),
 plant INTEGER NOT NULL CHECK(plant IN (0,1)),
 featured INTEGER NOT NULL CHECK(featured IN (0,1)),
 available INTEGER NOT NULL CHECK(available IN (0,1)),
 photo_base64 TEXT,
 created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS custom_products_category_idx ON custom_products(category);

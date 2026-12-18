CREATE TABLE IF NOT EXISTS orders (
 ref TEXT PRIMARY KEY, name TEXT NOT NULL, phone TEXT NOT NULL, notes TEXT NOT NULL DEFAULT '',
 items TEXT NOT NULL, total INTEGER NOT NULL CHECK(total>=0),
 status TEXT NOT NULL DEFAULT 'Pending' CHECK(status IN ('Pending','Accepted','Preparing','Ready','Completed','Cancelled')),
 created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS reservations (
 ref TEXT PRIMARY KEY, name TEXT NOT NULL, phone TEXT NOT NULL,
 date TEXT NOT NULL, time TEXT NOT NULL, guests INTEGER NOT NULL CHECK(guests BETWEEN 1 AND 8),
 purpose TEXT NOT NULL, notes TEXT NOT NULL DEFAULT '',
 status TEXT NOT NULL DEFAULT 'Pending' CHECK(status IN ('Pending','Confirmed','Seated','Completed','Cancelled')),
 created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS messages (
 ref TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL, subject TEXT NOT NULL, message TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS menu_overrides (
 id TEXT PRIMARY KEY, price INTEGER NOT NULL CHECK(price BETWEEN 1 AND 10000),
 available INTEGER NOT NULL CHECK(available IN (0,1)), featured INTEGER NOT NULL CHECK(featured IN (0,1))
);
CREATE INDEX IF NOT EXISTS orders_created_idx ON orders(created_at DESC);
CREATE INDEX IF NOT EXISTS reservations_created_idx ON reservations(created_at DESC);
CREATE INDEX IF NOT EXISTS reservations_slot_idx ON reservations(date,time,status);
CREATE INDEX IF NOT EXISTS messages_created_idx ON messages(created_at DESC);

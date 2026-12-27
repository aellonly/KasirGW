CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;

CREATE TABLE categories (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL COLLATE NOCASE UNIQUE
);

CREATE TABLE products (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  price INTEGER NOT NULL,
  cost INTEGER NOT NULL DEFAULT 0,
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  barcode TEXT,
  unit TEXT NOT NULL DEFAULT '',
  stock INTEGER,                       -- NULL: stok tidak dihitung
  min_stock INTEGER NOT NULL DEFAULT 0,
  favorite INTEGER NOT NULL DEFAULT 0,
  photo_ver INTEGER NOT NULL DEFAULT 0, -- 0: tanpa foto
  deleted INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX products_barcode ON products(barcode) WHERE barcode IS NOT NULL AND deleted = 0;

CREATE TABLE assets (key TEXT PRIMARY KEY, data BLOB NOT NULL);

CREATE TABLE shifts (
  id INTEGER PRIMARY KEY,
  cashier TEXT NOT NULL,
  opened_at INTEGER NOT NULL,
  opening_cash INTEGER NOT NULL,
  closed_at INTEGER,
  expected_cash INTEGER,
  counted_cash INTEGER,
  note TEXT NOT NULL DEFAULT ''
);
CREATE UNIQUE INDEX one_open_shift ON shifts((1)) WHERE closed_at IS NULL;

CREATE TABLE cash_moves (
  id INTEGER PRIMARY KEY,
  shift_id INTEGER NOT NULL REFERENCES shifts(id),
  amount INTEGER NOT NULL,             -- positif masuk, negatif keluar
  note TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX cash_moves_shift ON cash_moves(shift_id);

CREATE TABLE sales (
  id INTEGER PRIMARY KEY,
  request_id TEXT NOT NULL UNIQUE,     -- mencegah transaksi ganda saat tombol ditekan dua kali
  no TEXT NOT NULL,
  at INTEGER NOT NULL,
  day TEXT NOT NULL,
  hour INTEGER NOT NULL,
  cashier TEXT NOT NULL,
  customer TEXT NOT NULL,
  note TEXT NOT NULL,
  shift_id INTEGER REFERENCES shifts(id),
  items INTEGER NOT NULL,
  subtotal INTEGER NOT NULL,
  discount INTEGER NOT NULL,
  service INTEGER NOT NULL,
  tax INTEGER NOT NULL,
  tax_name TEXT NOT NULL,
  tax_inclusive INTEGER NOT NULL,
  rounding INTEGER NOT NULL,
  total INTEGER NOT NULL,
  cost INTEGER NOT NULL,
  method TEXT NOT NULL,
  method_kind TEXT NOT NULL,
  paid INTEGER NOT NULL,
  change INTEGER NOT NULL,
  void_at INTEGER,
  void_reason TEXT NOT NULL DEFAULT ''
);
CREATE INDEX sales_day ON sales(day);
CREATE INDEX sales_shift ON sales(shift_id);

CREATE TABLE sale_items (
  id INTEGER PRIMARY KEY,
  sale_id INTEGER NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  product_id INTEGER,
  name TEXT NOT NULL,
  price INTEGER NOT NULL,
  cost INTEGER NOT NULL,
  qty INTEGER NOT NULL,
  discount INTEGER NOT NULL,
  total INTEGER NOT NULL,
  note TEXT NOT NULL,
  tracked INTEGER NOT NULL             -- 1: stok dikurangi saat terjual
);
CREATE INDEX sale_items_sale ON sale_items(sale_id);

CREATE TABLE held (
  id INTEGER PRIMARY KEY,
  label TEXT NOT NULL,
  at INTEGER NOT NULL,
  cart TEXT NOT NULL
);

CREATE TABLE stock_moves (
  id INTEGER PRIMARY KEY,
  product_id INTEGER NOT NULL REFERENCES products(id),
  delta INTEGER NOT NULL,
  after INTEGER NOT NULL,
  reason TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX stock_moves_product ON stock_moves(product_id, id);

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { hashPassword } = require('./security');

const PRODUCTS = [
  ['Rose Bouquet', 'bouquets', 'A romantic hand-tied bouquet of fresh roses, wrapped for gifting.', 4599, 5599, 24, 'images/img-1.jpg', 1],
  ['Spring Mix', 'seasonal', 'A bright seasonal arrangement with soft spring colours.', 8999, 10599, 18, 'images/img-2.jpg', 1],
  ['Red Roses', 'roses', 'Classic red roses selected for freshness and colour.', 3599, 3999, 40, 'images/img-3.jpg', 1],
  ['Gift Box Special', 'gifts', 'Flowers presented in an elegant gift box for special occasions.', 12099, 14999, 12, 'images/img-4.jpg', 1],
  ['Mixed Bouquet', 'bouquets', 'A balanced mix of seasonal blooms and greenery.', 7599, 8999, 20, 'images/img-5.jpg', 0],
  ['Summer Collection', 'seasonal', 'Sunny summer flowers arranged in a fresh, cheerful style.', 6599, 6999, 16, 'images/img-6.jpg', 0],
  ['Rose Gift Box', 'gifts', 'Premium roses in a keepsake gift box.', 15599, 18999, 9, 'images/img-7.jpg', 1],
  ['Spring Bouquet', 'bouquets', 'Soft pastel blooms inspired by the first days of spring.', 8599, 9599, 15, 'images/img-8.jpg', 0],
  ['Special Gift Set', 'gifts', 'A generous floral gift set made to make an entrance.', 13599, 14299, 11, 'images/img-9.jpg', 0],
];

function openDatabase(filename) {
  if (filename !== ':memory:') fs.mkdirSync(path.dirname(filename), { recursive: true });
  const db = new DatabaseSync(filename);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'customer' CHECK (role IN ('customer','admin')),
      phone TEXT NOT NULL DEFAULT '',
      city TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      postal_code TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      token_hash TEXT NOT NULL UNIQUE,
      user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      category TEXT NOT NULL CHECK (category IN ('bouquets','roses','seasonal','gifts')),
      description TEXT NOT NULL DEFAULT '',
      price_halalas INTEGER NOT NULL CHECK (price_halalas >= 0),
      compare_at_halalas INTEGER CHECK (compare_at_halalas IS NULL OR compare_at_halalas >= price_halalas),
      stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
      image_url TEXT NOT NULL DEFAULT 'images/img-1.jpg',
      featured INTEGER NOT NULL DEFAULT 0 CHECK (featured IN (0,1)),
      active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS cart_items (
      owner_key TEXT NOT NULL,
      product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      quantity INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 99),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (owner_key, product_id)
    );

    CREATE TABLE IF NOT EXISTS wishlist_items (
      owner_key TEXT NOT NULL,
      product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (owner_key, product_id)
    );

    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      customer_name TEXT NOT NULL,
      customer_email TEXT NOT NULL COLLATE NOCASE,
      customer_phone TEXT NOT NULL,
      city TEXT NOT NULL,
      address TEXT NOT NULL,
      postal_code TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      anonymous_gift INTEGER NOT NULL DEFAULT 0 CHECK (anonymous_gift IN (0,1)),
      gift_message TEXT NOT NULL DEFAULT '',
      delivery_method TEXT NOT NULL CHECK (delivery_method IN ('branch_pickup','delivery_company')),
      branch TEXT NOT NULL DEFAULT '',
      delivery_company TEXT NOT NULL DEFAULT '',
      payment_method TEXT NOT NULL CHECK (payment_method IN ('cash_on_delivery','card_on_delivery','bank_transfer')),
      payment_status TEXT NOT NULL DEFAULT 'pending' CHECK (payment_status IN ('pending','paid','refunded')),
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','confirmed','preparing','shipped','delivered','cancelled')),
      subtotal_halalas INTEGER NOT NULL,
      delivery_halalas INTEGER NOT NULL,
      vat_included_halalas INTEGER NOT NULL,
      total_halalas INTEGER NOT NULL,
      stock_restored INTEGER NOT NULL DEFAULT 0 CHECK (stock_restored IN (0,1)),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS order_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
      product_name TEXT NOT NULL,
      image_url TEXT NOT NULL DEFAULT '',
      unit_price_halalas INTEGER NOT NULL,
      quantity INTEGER NOT NULL CHECK (quantity > 0),
      line_total_halalas INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS contact_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','read','replied')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS reviews (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      customer_name TEXT NOT NULL,
      rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
      comment TEXT NOT NULL,
      approved INTEGER NOT NULL DEFAULT 1 CHECK (approved IN (0,1)),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_products_category ON products(category, active);
    CREATE INDEX IF NOT EXISTS idx_orders_email ON orders(customer_email);
    CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
  `);
  seed(db);
  return db;
}

function seed(db) {
  const count = db.prepare('SELECT COUNT(*) AS count FROM products').get().count;
  if (count === 0) {
    const insert = db.prepare(`
      INSERT INTO products
        (name, category, description, price_halalas, compare_at_halalas, stock, image_url, featured)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const product of PRODUCTS) insert.run(...product);
  }

  const reviewCount = db.prepare('SELECT COUNT(*) AS count FROM reviews').get().count;
  if (reviewCount === 0) {
    const insert = db.prepare('INSERT INTO reviews (customer_name, rating, comment) VALUES (?, ?, ?)');
    insert.run('Ali', 5, 'Amazing experience! The flowers were fresh and beautiful, and delivery was quick.');
    insert.run('Sara', 5, 'The bouquet was stunning and customer service was professional and responsive.');
    insert.run('Fahad', 5, 'Fresh flowers, excellent quality, and my order arrived on time.');
  }

  const adminEmail = (process.env.ADMIN_EMAIL || 'admin@bloomhaven.local').trim().toLowerCase();
  const allowDemoAdmin = process.env.NODE_ENV !== 'production' || process.env.ALLOW_DEMO_ADMIN === 'true';
  const adminPassword = process.env.ADMIN_PASSWORD || (allowDemoAdmin ? 'Admin123!' : '');
  if (adminPassword) {
    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(adminEmail);
    if (!existing) {
      db.prepare(`
        INSERT INTO users (name, email, password_hash, role)
        VALUES (?, ?, ?, 'admin')
      `).run('BloomHaven Admin', adminEmail, hashPassword(adminPassword));
    }
  }
}

module.exports = { openDatabase };

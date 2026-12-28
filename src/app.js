const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const crypto = require('node:crypto');
const { openDatabase } = require('./db');
const { hashPassword, verifyPassword, createToken, hashToken } = require('./security');

const ROOT = path.resolve(__dirname, '..');
const SESSION_COOKIE = 'bh_session';
const SESSION_DAYS = 30;
const CATEGORIES = new Set(['bouquets', 'roses', 'seasonal', 'gifts']);
const ORDER_STATUSES = new Set(['pending', 'confirmed', 'preparing', 'shipped', 'delivered', 'cancelled']);
const PAYMENT_STATUSES = new Set(['pending', 'paid', 'refunded']);
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4',
  '.ico': 'image/x-icon',
};

class HttpError extends Error {
  constructor(status, message, code = 'error') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function clean(value, max = 500) {
  return String(value ?? '').trim().slice(0, max);
}

function requireFields(body, fields) {
  const missing = fields.filter((field) => !clean(body[field], 2000));
  if (missing.length) throw new HttpError(400, `Missing required field: ${missing[0]}`, 'validation_error');
}

function validEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function money(halalas) {
  return Math.round(halalas) / 100;
}

function productView(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    description: row.description,
    price: money(row.price_halalas),
    compareAtPrice: row.compare_at_halalas == null ? null : money(row.compare_at_halalas),
    stock: row.stock,
    imageUrl: row.image_url,
    featured: Boolean(row.featured),
    active: Boolean(row.active),
  };
}

function userView(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    phone: row.phone,
    city: row.city,
    address: row.address,
    postalCode: row.postal_code,
    createdAt: row.created_at,
  };
}

function orderView(db, row) {
  const items = db.prepare('SELECT * FROM order_items WHERE order_id = ? ORDER BY id').all(row.id);
  return {
    id: row.id,
    code: row.code,
    status: row.status,
    paymentMethod: row.payment_method,
    paymentStatus: row.payment_status,
    customer: {
      name: row.customer_name,
      email: row.customer_email,
      phone: row.customer_phone,
      city: row.city,
      address: row.address,
      postalCode: row.postal_code,
    },
    notes: row.notes,
    anonymousGift: Boolean(row.anonymous_gift),
    giftMessage: row.gift_message,
    delivery: {
      method: row.delivery_method,
      branch: row.branch,
      company: row.delivery_company,
    },
    totals: {
      subtotal: money(row.subtotal_halalas),
      delivery: money(row.delivery_halalas),
      vatIncluded: money(row.vat_included_halalas),
      total: money(row.total_halalas),
      currency: 'SAR',
    },
    items: items.map((item) => ({
      productId: item.product_id,
      name: item.product_name,
      imageUrl: item.image_url,
      unitPrice: money(item.unit_price_halalas),
      quantity: item.quantity,
      lineTotal: money(item.line_total_halalas),
    })),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function parseCookies(req) {
  const cookies = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const index = part.indexOf('=');
    if (index > 0) cookies[part.slice(0, index).trim()] = decodeURIComponent(part.slice(index + 1).trim());
  }
  return cookies;
}

function sendJson(res, status, payload, headers = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(body);
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 1024 * 1024) throw new HttpError(413, 'Request body is too large', 'payload_too_large');
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'Request body must be valid JSON', 'invalid_json');
  }
}

function createApp(options = {}) {
  const dbPath = options.dbPath || process.env.DATABASE_PATH || path.join(ROOT, 'data', 'bloomhaven.db');
  const db = openDatabase(dbPath);
  const loginAttempts = new Map();

  function sessionCookie(token) {
    const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
    return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${secure}`;
  }

  function clearCookie() {
    return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
  }

  function getSession(req) {
    const token = parseCookies(req)[SESSION_COOKIE];
    if (!token) return null;
    const session = db.prepare(`
      SELECT s.*, u.name, u.email, u.role, u.phone, u.city, u.address, u.postal_code, u.created_at AS user_created_at
      FROM sessions s LEFT JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ? AND s.expires_at > datetime('now')
    `).get(hashToken(token));
    if (!session) return null;
    return {
      id: session.id,
      userId: session.user_id,
      user: session.user_id ? userView({
        id: session.user_id,
        name: session.name,
        email: session.email,
        role: session.role,
        phone: session.phone,
        city: session.city,
        address: session.address,
        postal_code: session.postal_code,
        created_at: session.user_created_at,
      }) : null,
    };
  }

  function ensureSession(req, res) {
    let session = getSession(req);
    if (session) return session;
    const token = createToken();
    const expires = new Date(Date.now() + SESSION_DAYS * 86400 * 1000).toISOString().replace('T', ' ').slice(0, 19);
    const result = db.prepare('INSERT INTO sessions (token_hash, expires_at) VALUES (?, ?)').run(hashToken(token), expires);
    res.setHeader('Set-Cookie', sessionCookie(token));
    session = { id: Number(result.lastInsertRowid), userId: null, user: null };
    return session;
  }

  function ownerKey(session) {
    return session.userId ? `user:${session.userId}` : `session:${session.id}`;
  }

  function requireUser(session) {
    if (!session.user) throw new HttpError(401, 'Please sign in to continue', 'unauthorized');
    return session.user;
  }

  function requireAdmin(session) {
    const user = requireUser(session);
    if (user.role !== 'admin') throw new HttpError(403, 'Admin access is required', 'forbidden');
    return user;
  }

  function mergeGuestData(session, userId) {
    const guestKey = `session:${session.id}`;
    const userKey = `user:${userId}`;
    if (guestKey === userKey) return;
    db.exec('BEGIN');
    try {
      const guestCart = db.prepare('SELECT product_id, quantity FROM cart_items WHERE owner_key = ?').all(guestKey);
      const upsertCart = db.prepare(`
        INSERT INTO cart_items (owner_key, product_id, quantity)
        VALUES (?, ?, ?)
        ON CONFLICT(owner_key, product_id)
        DO UPDATE SET quantity = MIN(99, cart_items.quantity + excluded.quantity), updated_at = datetime('now')
      `);
      for (const item of guestCart) upsertCart.run(userKey, item.product_id, item.quantity);
      db.prepare('DELETE FROM cart_items WHERE owner_key = ?').run(guestKey);
      db.prepare(`
        INSERT OR IGNORE INTO wishlist_items (owner_key, product_id)
        SELECT ?, product_id FROM wishlist_items WHERE owner_key = ?
      `).run(userKey, guestKey);
      db.prepare('DELETE FROM wishlist_items WHERE owner_key = ?').run(guestKey);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function attachUserToSession(session, userId) {
    mergeGuestData(session, userId);
    db.prepare('UPDATE sessions SET user_id = ? WHERE id = ?').run(userId, session.id);
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
    session.userId = userId;
    session.user = userView(user);
    return session.user;
  }

  function cartView(session) {
    const rows = db.prepare(`
      SELECT c.quantity, p.*
      FROM cart_items c JOIN products p ON p.id = c.product_id
      WHERE c.owner_key = ? AND p.active = 1
      ORDER BY c.created_at, p.id
    `).all(ownerKey(session));
    const items = rows.map((row) => ({
      product: productView(row),
      quantity: row.quantity,
      lineTotal: money(row.price_halalas * row.quantity),
    }));
    const subtotalHalalas = rows.reduce((sum, row) => sum + row.price_halalas * row.quantity, 0);
    return {
      items,
      count: items.reduce((sum, item) => sum + item.quantity, 0),
      subtotal: money(subtotalHalalas),
      currency: 'SAR',
    };
  }

  function wishlistView(session) {
    const rows = db.prepare(`
      SELECT p.* FROM wishlist_items w JOIN products p ON p.id = w.product_id
      WHERE w.owner_key = ? AND p.active = 1 ORDER BY w.created_at DESC
    `).all(ownerKey(session));
    return { items: rows.map(productView), count: rows.length };
  }

  function getProduct(id, { includeInactive = false } = {}) {
    const product = db.prepare(`SELECT * FROM products WHERE id = ? ${includeInactive ? '' : 'AND active = 1'}`).get(id);
    if (!product) throw new HttpError(404, 'Product not found', 'not_found');
    return product;
  }

  function validateProductInput(body, existing = {}) {
    const name = clean(body.name ?? existing.name, 120);
    const category = clean(body.category ?? existing.category, 40);
    const description = clean(body.description ?? existing.description, 1000);
    const price = Number(body.price ?? (existing.price_halalas != null ? existing.price_halalas / 100 : NaN));
    const compareRaw = body.compareAtPrice === undefined
      ? (existing.compare_at_halalas == null ? null : existing.compare_at_halalas / 100)
      : body.compareAtPrice;
    const compareAtPrice = compareRaw === null || compareRaw === '' ? null : Number(compareRaw);
    const stock = Number(body.stock ?? existing.stock ?? 0);
    const imageUrl = clean(body.imageUrl ?? existing.image_url ?? 'images/img-1.jpg', 500);
    const featured = body.featured === undefined ? Boolean(existing.featured) : Boolean(body.featured);
    const active = body.active === undefined ? (existing.active === undefined ? true : Boolean(existing.active)) : Boolean(body.active);

    if (!name) throw new HttpError(400, 'Product name is required', 'validation_error');
    if (!CATEGORIES.has(category)) throw new HttpError(400, 'Invalid product category', 'validation_error');
    if (!Number.isFinite(price) || price < 0) throw new HttpError(400, 'Invalid product price', 'validation_error');
    if (compareAtPrice !== null && (!Number.isFinite(compareAtPrice) || compareAtPrice < price)) {
      throw new HttpError(400, 'Compare-at price must be greater than or equal to price', 'validation_error');
    }
    if (!Number.isInteger(stock) || stock < 0 || stock > 100000) throw new HttpError(400, 'Invalid stock quantity', 'validation_error');
    if (!/^(images\/[a-zA-Z0-9._-]+|https:\/\/[^\s]+)$/.test(imageUrl)) {
      throw new HttpError(400, 'Image must be a local images/ path or an https URL', 'validation_error');
    }
    return {
      name,
      category,
      description,
      priceHalalas: Math.round(price * 100),
      compareAtHalalas: compareAtPrice === null ? null : Math.round(compareAtPrice * 100),
      stock,
      imageUrl,
      featured: featured ? 1 : 0,
      active: active ? 1 : 0,
    };
  }

  async function handleApi(req, res, url) {
    const method = req.method;
    const pathname = url.pathname;
    const session = ensureSession(req, res);

    if (method !== 'GET') {
      const origin = req.headers.origin;
      const host = req.headers.host;
      if (origin && host) {
        try {
          if (new URL(origin).host !== host) throw new HttpError(403, 'Cross-site requests are not allowed', 'forbidden');
        } catch (error) {
          if (error instanceof HttpError) throw error;
          throw new HttpError(403, 'Invalid request origin', 'forbidden');
        }
      }
    }

    if (method === 'GET' && pathname === '/api/health') {
      return sendJson(res, 200, { ok: true, service: 'BloomHaven API', database: 'sqlite' });
    }

    if (method === 'GET' && pathname === '/api/categories') {
      const rows = db.prepare(`
        SELECT category, COUNT(*) AS count FROM products WHERE active = 1 GROUP BY category ORDER BY category
      `).all();
      return sendJson(res, 200, { categories: rows });
    }

    if (method === 'GET' && pathname === '/api/products') {
      const search = clean(url.searchParams.get('search'), 100);
      const category = clean(url.searchParams.get('category'), 40);
      const sort = clean(url.searchParams.get('sort') || 'featured', 40);
      const min = url.searchParams.get('minPrice');
      const max = url.searchParams.get('maxPrice');
      const clauses = ['active = 1'];
      const params = [];
      if (search) {
        clauses.push('(name LIKE ? OR description LIKE ? OR category LIKE ?)');
        params.push(`%${search}%`, `%${search}%`, `%${search}%`);
      }
      if (category && category !== 'all') {
        if (!CATEGORIES.has(category)) throw new HttpError(400, 'Invalid category', 'validation_error');
        clauses.push('category = ?');
        params.push(category);
      }
      if (min !== null && min !== '') {
        const value = Number(min);
        if (!Number.isFinite(value) || value < 0) throw new HttpError(400, 'Invalid minimum price', 'validation_error');
        clauses.push('price_halalas >= ?');
        params.push(Math.round(value * 100));
      }
      if (max !== null && max !== '') {
        const value = Number(max);
        if (!Number.isFinite(value) || value < 0) throw new HttpError(400, 'Invalid maximum price', 'validation_error');
        clauses.push('price_halalas <= ?');
        params.push(Math.round(value * 100));
      }
      const orderBy = {
        featured: 'featured DESC, id ASC',
        'price-low': 'price_halalas ASC, id ASC',
        'price-high': 'price_halalas DESC, id ASC',
        name: 'name COLLATE NOCASE ASC',
        newest: 'created_at DESC, id DESC',
      }[sort] || 'featured DESC, id ASC';
      const rows = db.prepare(`SELECT * FROM products WHERE ${clauses.join(' AND ')} ORDER BY ${orderBy}`).all(...params);
      return sendJson(res, 200, { products: rows.map(productView) });
    }

    const productMatch = pathname.match(/^\/api\/products\/(\d+)$/);
    if (method === 'GET' && productMatch) {
      return sendJson(res, 200, { product: productView(getProduct(Number(productMatch[1]))) });
    }

    if (method === 'GET' && pathname === '/api/reviews') {
      const rows = db.prepare(`
        SELECT id, customer_name, rating, comment, created_at
        FROM reviews WHERE approved = 1 ORDER BY created_at DESC, id DESC LIMIT 50
      `).all();
      return sendJson(res, 200, {
        reviews: rows.map((row) => ({
          id: row.id,
          customerName: row.customer_name,
          rating: row.rating,
          comment: row.comment,
          createdAt: row.created_at,
        })),
      });
    }

    if (method === 'POST' && pathname === '/api/reviews') {
      const user = requireUser(session);
      const body = await readJson(req);
      const rating = Number(body.rating);
      const comment = clean(body.comment, 1000);
      if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw new HttpError(400, 'Rating must be between 1 and 5', 'validation_error');
      if (comment.length < 3) throw new HttpError(400, 'Please write a short review', 'validation_error');
      const result = db.prepare('INSERT INTO reviews (user_id, customer_name, rating, comment) VALUES (?, ?, ?, ?)')
        .run(user.id, user.name, rating, comment);
      return sendJson(res, 201, { review: { id: Number(result.lastInsertRowid), customerName: user.name, rating, comment } });
    }

    if (method === 'POST' && pathname === '/api/contact') {
      const body = await readJson(req);
      requireFields(body, ['name', 'email', 'message']);
      const name = clean(body.name, 120);
      const email = clean(body.email, 200).toLowerCase();
      const phone = clean(body.phone, 40);
      const message = clean(body.message, 2000);
      if (!validEmail(email)) throw new HttpError(400, 'Please enter a valid email address', 'validation_error');
      const result = db.prepare('INSERT INTO contact_messages (name, email, phone, message) VALUES (?, ?, ?, ?)')
        .run(name, email, phone, message);
      return sendJson(res, 201, { ok: true, messageId: Number(result.lastInsertRowid) });
    }

    if (method === 'GET' && pathname === '/api/auth/me') {
      return sendJson(res, 200, { user: session.user });
    }

    if (method === 'POST' && pathname === '/api/auth/register') {
      const body = await readJson(req);
      requireFields(body, ['name', 'email', 'password']);
      const name = clean(body.name, 120);
      const email = clean(body.email, 200).toLowerCase();
      const password = String(body.password || '');
      if (!validEmail(email)) throw new HttpError(400, 'Please enter a valid email address', 'validation_error');
      if (password.length < 8) throw new HttpError(400, 'Password must be at least 8 characters', 'validation_error');
      if (db.prepare('SELECT id FROM users WHERE email = ?').get(email)) {
        throw new HttpError(409, 'An account with this email already exists', 'email_exists');
      }
      const result = db.prepare('INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)')
        .run(name, email, hashPassword(password));
      const user = attachUserToSession(session, Number(result.lastInsertRowid));
      return sendJson(res, 201, { user });
    }

    if (method === 'POST' && pathname === '/api/auth/login') {
      const body = await readJson(req);
      requireFields(body, ['email', 'password']);
      const email = clean(body.email, 200).toLowerCase();
      const key = `${req.socket.remoteAddress || 'unknown'}:${email}`;
      const now = Date.now();
      const attempts = (loginAttempts.get(key) || []).filter((time) => now - time < 15 * 60 * 1000);
      if (attempts.length >= 10) throw new HttpError(429, 'Too many sign-in attempts. Please try again later.', 'rate_limited');
      const userRow = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
      if (!userRow || !verifyPassword(String(body.password || ''), userRow.password_hash)) {
        attempts.push(now);
        loginAttempts.set(key, attempts);
        throw new HttpError(401, 'Email or password is incorrect', 'invalid_credentials');
      }
      loginAttempts.delete(key);
      const user = attachUserToSession(session, userRow.id);
      return sendJson(res, 200, { user });
    }

    if (method === 'POST' && pathname === '/api/auth/logout') {
      db.prepare('DELETE FROM sessions WHERE id = ?').run(session.id);
      res.setHeader('Set-Cookie', clearCookie());
      return sendJson(res, 200, { ok: true });
    }

    if (method === 'PATCH' && pathname === '/api/auth/profile') {
      const user = requireUser(session);
      const body = await readJson(req);
      const name = clean(body.name ?? user.name, 120);
      const phone = clean(body.phone ?? user.phone, 40);
      const city = clean(body.city ?? user.city, 100);
      const address = clean(body.address ?? user.address, 500);
      const postalCode = clean(body.postalCode ?? user.postalCode, 30);
      if (!name) throw new HttpError(400, 'Name is required', 'validation_error');
      db.prepare(`
        UPDATE users SET name = ?, phone = ?, city = ?, address = ?, postal_code = ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(name, phone, city, address, postalCode, user.id);
      const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
      return sendJson(res, 200, { user: userView(updated) });
    }

    if (method === 'GET' && pathname === '/api/cart') {
      return sendJson(res, 200, { cart: cartView(session) });
    }

    if (method === 'POST' && pathname === '/api/cart/items') {
      const body = await readJson(req);
      const productId = Number(body.productId);
      const quantity = Number(body.quantity ?? 1);
      if (!Number.isInteger(productId) || !Number.isInteger(quantity) || quantity < 1 || quantity > 99) {
        throw new HttpError(400, 'Invalid product or quantity', 'validation_error');
      }
      const product = getProduct(productId);
      const existing = db.prepare('SELECT quantity FROM cart_items WHERE owner_key = ? AND product_id = ?')
        .get(ownerKey(session), productId);
      const nextQuantity = (existing?.quantity || 0) + quantity;
      if (nextQuantity > product.stock) throw new HttpError(409, `Only ${product.stock} item(s) are available`, 'insufficient_stock');
      db.prepare(`
        INSERT INTO cart_items (owner_key, product_id, quantity) VALUES (?, ?, ?)
        ON CONFLICT(owner_key, product_id)
        DO UPDATE SET quantity = excluded.quantity, updated_at = datetime('now')
      `).run(ownerKey(session), productId, nextQuantity);
      return sendJson(res, 201, { cart: cartView(session) });
    }

    const cartItemMatch = pathname.match(/^\/api\/cart\/items\/(\d+)$/);
    if (cartItemMatch && method === 'PATCH') {
      const body = await readJson(req);
      const productId = Number(cartItemMatch[1]);
      const quantity = Number(body.quantity);
      if (!Number.isInteger(quantity) || quantity < 0 || quantity > 99) {
        throw new HttpError(400, 'Quantity must be between 0 and 99', 'validation_error');
      }
      if (quantity === 0) {
        db.prepare('DELETE FROM cart_items WHERE owner_key = ? AND product_id = ?').run(ownerKey(session), productId);
      } else {
        const product = getProduct(productId);
        if (quantity > product.stock) throw new HttpError(409, `Only ${product.stock} item(s) are available`, 'insufficient_stock');
        db.prepare(`
          INSERT INTO cart_items (owner_key, product_id, quantity) VALUES (?, ?, ?)
          ON CONFLICT(owner_key, product_id)
          DO UPDATE SET quantity = excluded.quantity, updated_at = datetime('now')
        `).run(ownerKey(session), productId, quantity);
      }
      return sendJson(res, 200, { cart: cartView(session) });
    }

    if (cartItemMatch && method === 'DELETE') {
      db.prepare('DELETE FROM cart_items WHERE owner_key = ? AND product_id = ?')
        .run(ownerKey(session), Number(cartItemMatch[1]));
      return sendJson(res, 200, { cart: cartView(session) });
    }

    if (method === 'GET' && pathname === '/api/wishlist') {
      return sendJson(res, 200, { wishlist: wishlistView(session) });
    }

    if (method === 'POST' && pathname === '/api/wishlist/toggle') {
      const body = await readJson(req);
      const productId = Number(body.productId);
      if (!Number.isInteger(productId)) throw new HttpError(400, 'Invalid product', 'validation_error');
      getProduct(productId);
      const existing = db.prepare('SELECT 1 AS found FROM wishlist_items WHERE owner_key = ? AND product_id = ?')
        .get(ownerKey(session), productId);
      if (existing) {
        db.prepare('DELETE FROM wishlist_items WHERE owner_key = ? AND product_id = ?').run(ownerKey(session), productId);
      } else {
        db.prepare('INSERT INTO wishlist_items (owner_key, product_id) VALUES (?, ?)').run(ownerKey(session), productId);
      }
      return sendJson(res, 200, { wishlist: wishlistView(session), saved: !existing });
    }

    const wishlistMatch = pathname.match(/^\/api\/wishlist\/(\d+)$/);
    if (wishlistMatch && method === 'DELETE') {
      db.prepare('DELETE FROM wishlist_items WHERE owner_key = ? AND product_id = ?')
        .run(ownerKey(session), Number(wishlistMatch[1]));
      return sendJson(res, 200, { wishlist: wishlistView(session) });
    }

    if (method === 'POST' && pathname === '/api/orders') {
      const body = await readJson(req);
      requireFields(body, ['name', 'email', 'phone', 'city', 'address', 'deliveryMethod', 'paymentMethod']);
      const customer = {
        name: clean(body.name, 120),
        email: clean(body.email, 200).toLowerCase(),
        phone: clean(body.phone, 40),
        city: clean(body.city, 100),
        address: clean(body.address, 500),
        postalCode: clean(body.postalCode, 30),
      };
      if (!validEmail(customer.email)) throw new HttpError(400, 'Please enter a valid email address', 'validation_error');
      if (!/^\+?[\d\s-]{9,20}$/.test(customer.phone)) throw new HttpError(400, 'Please enter a valid phone number', 'validation_error');
      const deliveryMethod = clean(body.deliveryMethod, 40);
      const paymentMethod = clean(body.paymentMethod, 40);
      if (!['branch_pickup', 'delivery_company'].includes(deliveryMethod)) {
        throw new HttpError(400, 'Invalid delivery method', 'validation_error');
      }
      if (!['cash_on_delivery', 'card_on_delivery', 'bank_transfer'].includes(paymentMethod)) {
        throw new HttpError(400, 'Invalid payment method', 'validation_error');
      }
      const branch = clean(body.branch, 80);
      const deliveryCompany = clean(body.deliveryCompany, 80);
      if (deliveryMethod === 'branch_pickup' && !branch) throw new HttpError(400, 'Please select a branch', 'validation_error');
      if (deliveryMethod === 'delivery_company' && !deliveryCompany) {
        throw new HttpError(400, 'Please select a delivery company', 'validation_error');
      }

      const rows = db.prepare(`
        SELECT c.quantity, p.* FROM cart_items c JOIN products p ON p.id = c.product_id
        WHERE c.owner_key = ? AND p.active = 1 ORDER BY p.id
      `).all(ownerKey(session));
      if (!rows.length) throw new HttpError(400, 'Your cart is empty', 'empty_cart');
      for (const row of rows) {
        if (row.quantity > row.stock) throw new HttpError(409, `${row.name} has only ${row.stock} item(s) available`, 'insufficient_stock');
      }

      const subtotal = rows.reduce((sum, row) => sum + row.price_halalas * row.quantity, 0);
      const delivery = deliveryMethod === 'branch_pickup' || subtotal >= 20000 ? 0 : 2000;
      const total = subtotal + delivery;
      const vatIncluded = Math.round(total * 15 / 115);
      const datePart = new Date().toISOString().slice(0, 10).replaceAll('-', '');
      const code = `BH-${datePart}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

      let orderId;
      db.exec('BEGIN IMMEDIATE');
      try {
        const result = db.prepare(`
          INSERT INTO orders (
            code, user_id, customer_name, customer_email, customer_phone, city, address, postal_code,
            notes, anonymous_gift, gift_message, delivery_method, branch, delivery_company,
            payment_method, subtotal_halalas, delivery_halalas, vat_included_halalas, total_halalas
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          code,
          session.userId,
          customer.name,
          customer.email,
          customer.phone,
          customer.city,
          customer.address,
          customer.postalCode,
          clean(body.notes, 1000),
          body.anonymousGift ? 1 : 0,
          clean(body.giftMessage, 500),
          deliveryMethod,
          branch,
          deliveryCompany,
          paymentMethod,
          subtotal,
          delivery,
          vatIncluded,
          total,
        );
        orderId = Number(result.lastInsertRowid);
        const insertItem = db.prepare(`
          INSERT INTO order_items
            (order_id, product_id, product_name, image_url, unit_price_halalas, quantity, line_total_halalas)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `);
        const decrement = db.prepare('UPDATE products SET stock = stock - ?, updated_at = datetime(\'now\') WHERE id = ? AND stock >= ?');
        for (const row of rows) {
          insertItem.run(orderId, row.id, row.name, row.image_url, row.price_halalas, row.quantity, row.price_halalas * row.quantity);
          const updated = decrement.run(row.quantity, row.id, row.quantity);
          if (!updated.changes) throw new HttpError(409, `${row.name} is no longer available in that quantity`, 'insufficient_stock');
        }
        db.prepare('DELETE FROM cart_items WHERE owner_key = ?').run(ownerKey(session));
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }

      const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
      return sendJson(res, 201, { order: orderView(db, order) });
    }

    if (method === 'GET' && pathname === '/api/orders') {
      const user = requireUser(session);
      const rows = db.prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC, id DESC').all(user.id);
      return sendJson(res, 200, { orders: rows.map((row) => orderView(db, row)) });
    }

    if (method === 'GET' && pathname === '/api/orders/track') {
      const code = clean(url.searchParams.get('code'), 50).toUpperCase();
      const email = clean(url.searchParams.get('email'), 200).toLowerCase();
      if (!code || !validEmail(email)) throw new HttpError(400, 'Enter your order code and email', 'validation_error');
      const order = db.prepare('SELECT * FROM orders WHERE code = ? AND customer_email = ?').get(code, email);
      if (!order) throw new HttpError(404, 'No order matches that code and email', 'not_found');
      return sendJson(res, 200, { order: orderView(db, order) });
    }

    if (pathname.startsWith('/api/admin/')) {
      requireAdmin(session);

      if (method === 'GET' && pathname === '/api/admin/stats') {
        const stats = db.prepare(`
          SELECT
            (SELECT COUNT(*) FROM products WHERE active = 1) AS products,
            (SELECT COUNT(*) FROM users WHERE role = 'customer') AS customers,
            (SELECT COUNT(*) FROM orders) AS orders,
            (SELECT COUNT(*) FROM orders WHERE status = 'pending') AS pending_orders,
            (SELECT COALESCE(SUM(total_halalas), 0) FROM orders WHERE status != 'cancelled') AS revenue_halalas,
            (SELECT COUNT(*) FROM contact_messages WHERE status = 'new') AS new_messages,
            (SELECT COUNT(*) FROM products WHERE active = 1 AND stock <= 5) AS low_stock
        `).get();
        return sendJson(res, 200, {
          stats: {
            products: stats.products,
            customers: stats.customers,
            orders: stats.orders,
            pendingOrders: stats.pending_orders,
            revenue: money(stats.revenue_halalas),
            newMessages: stats.new_messages,
            lowStock: stats.low_stock,
            currency: 'SAR',
          },
        });
      }

      if (method === 'GET' && pathname === '/api/admin/products') {
        const rows = db.prepare('SELECT * FROM products ORDER BY active DESC, featured DESC, id DESC').all();
        return sendJson(res, 200, { products: rows.map(productView) });
      }

      if (method === 'POST' && pathname === '/api/admin/products') {
        const body = await readJson(req);
        const input = validateProductInput(body);
        const result = db.prepare(`
          INSERT INTO products
            (name, category, description, price_halalas, compare_at_halalas, stock, image_url, featured, active)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(input.name, input.category, input.description, input.priceHalalas, input.compareAtHalalas,
          input.stock, input.imageUrl, input.featured, input.active);
        return sendJson(res, 201, { product: productView(getProduct(Number(result.lastInsertRowid), { includeInactive: true })) });
      }

      const adminProductMatch = pathname.match(/^\/api\/admin\/products\/(\d+)$/);
      if (adminProductMatch && method === 'PATCH') {
        const id = Number(adminProductMatch[1]);
        const existing = getProduct(id, { includeInactive: true });
        const body = await readJson(req);
        const input = validateProductInput(body, existing);
        db.prepare(`
          UPDATE products SET name = ?, category = ?, description = ?, price_halalas = ?,
            compare_at_halalas = ?, stock = ?, image_url = ?, featured = ?, active = ?,
            updated_at = datetime('now')
          WHERE id = ?
        `).run(input.name, input.category, input.description, input.priceHalalas, input.compareAtHalalas,
          input.stock, input.imageUrl, input.featured, input.active, id);
        return sendJson(res, 200, { product: productView(getProduct(id, { includeInactive: true })) });
      }

      if (adminProductMatch && method === 'DELETE') {
        const id = Number(adminProductMatch[1]);
        getProduct(id, { includeInactive: true });
        db.prepare('UPDATE products SET active = 0, updated_at = datetime(\'now\') WHERE id = ?').run(id);
        return sendJson(res, 200, { ok: true, archived: true });
      }

      if (method === 'GET' && pathname === '/api/admin/orders') {
        const status = clean(url.searchParams.get('status'), 30);
        const rows = status && ORDER_STATUSES.has(status)
          ? db.prepare('SELECT * FROM orders WHERE status = ? ORDER BY created_at DESC, id DESC').all(status)
          : db.prepare('SELECT * FROM orders ORDER BY created_at DESC, id DESC').all();
        return sendJson(res, 200, { orders: rows.map((row) => orderView(db, row)) });
      }

      const adminOrderMatch = pathname.match(/^\/api\/admin\/orders\/(\d+)$/);
      if (adminOrderMatch && method === 'PATCH') {
        const id = Number(adminOrderMatch[1]);
        const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
        if (!order) throw new HttpError(404, 'Order not found', 'not_found');
        const body = await readJson(req);
        const status = body.status === undefined ? order.status : clean(body.status, 30);
        const paymentStatus = body.paymentStatus === undefined ? order.payment_status : clean(body.paymentStatus, 30);
        if (!ORDER_STATUSES.has(status)) throw new HttpError(400, 'Invalid order status', 'validation_error');
        if (!PAYMENT_STATUSES.has(paymentStatus)) throw new HttpError(400, 'Invalid payment status', 'validation_error');

        db.exec('BEGIN IMMEDIATE');
        try {
          if (status === 'cancelled' && !order.stock_restored) {
            const items = db.prepare('SELECT product_id, quantity FROM order_items WHERE order_id = ? AND product_id IS NOT NULL').all(id);
            const restore = db.prepare('UPDATE products SET stock = stock + ?, updated_at = datetime(\'now\') WHERE id = ?');
            for (const item of items) restore.run(item.quantity, item.product_id);
            db.prepare('UPDATE orders SET stock_restored = 1 WHERE id = ?').run(id);
          }
          db.prepare(`
            UPDATE orders SET status = ?, payment_status = ?, updated_at = datetime('now') WHERE id = ?
          `).run(status, paymentStatus, id);
          db.exec('COMMIT');
        } catch (error) {
          db.exec('ROLLBACK');
          throw error;
        }
        const updated = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
        return sendJson(res, 200, { order: orderView(db, updated) });
      }

      if (method === 'GET' && pathname === '/api/admin/messages') {
        const rows = db.prepare('SELECT * FROM contact_messages ORDER BY created_at DESC, id DESC LIMIT 100').all();
        return sendJson(res, 200, {
          messages: rows.map((row) => ({
            id: row.id,
            name: row.name,
            email: row.email,
            phone: row.phone,
            message: row.message,
            status: row.status,
            createdAt: row.created_at,
          })),
        });
      }

      const messageMatch = pathname.match(/^\/api\/admin\/messages\/(\d+)$/);
      if (messageMatch && method === 'PATCH') {
        const body = await readJson(req);
        const status = clean(body.status, 20);
        if (!['new', 'read', 'replied'].includes(status)) throw new HttpError(400, 'Invalid message status', 'validation_error');
        const result = db.prepare('UPDATE contact_messages SET status = ? WHERE id = ?').run(status, Number(messageMatch[1]));
        if (!result.changes) throw new HttpError(404, 'Message not found', 'not_found');
        return sendJson(res, 200, { ok: true });
      }
    }

    throw new HttpError(404, 'API route not found', 'not_found');
  }

  function serveStatic(req, res, url) {
    let pathname = decodeURIComponent(url.pathname);
    if (pathname === '/') pathname = '/index.html';
    const allowed = /^\/[a-zA-Z0-9._-]+\.html$/.test(pathname)
      || pathname.startsWith('/css/')
      || pathname.startsWith('/js/')
      || pathname.startsWith('/images/');
    if (!allowed) throw new HttpError(404, 'Page not found', 'not_found');

    const filePath = path.resolve(ROOT, `.${pathname}`);
    if (!filePath.startsWith(`${ROOT}${path.sep}`)) throw new HttpError(403, 'Forbidden', 'forbidden');
    if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) throw new HttpError(404, 'Page not found', 'not_found');

    const ext = path.extname(filePath).toLowerCase();
    const stat = fs.statSync(filePath);
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': stat.size,
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600',
    });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(filePath).pipe(res);
  }

  const server = http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data: https:; media-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; base-uri 'self'; form-action 'self'");
    try {
      const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
      if (url.pathname.startsWith('/api/')) {
        await handleApi(req, res, url);
      } else if (req.method === 'GET' || req.method === 'HEAD') {
        serveStatic(req, res, url);
      } else {
        throw new HttpError(405, 'Method not allowed', 'method_not_allowed');
      }
    } catch (error) {
      if (res.headersSent) return res.end();
      const status = error instanceof HttpError ? error.status : 500;
      if (status === 500) console.error(error);
      sendJson(res, status, {
        error: {
          code: error instanceof HttpError ? error.code : 'server_error',
          message: status === 500 ? 'Something went wrong. Please try again.' : error.message,
        },
      });
    }
  });

  server.db = db;
  return server;
}

module.exports = { createApp };

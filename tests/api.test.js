const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createApp } = require('../src/app');

async function startServer(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bloomhaven-test-'));
  const server = createApp({ dbPath: path.join(dir, 'test.db') });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    server.db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return `http://127.0.0.1:${server.address().port}`;
}

function client(base) {
  let cookie = '';
  return async (pathname, options = {}) => {
    const response = await fetch(`${base}${pathname}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(cookie ? { Cookie: cookie } : {}),
        ...(options.headers || {}),
      },
      body: options.body && typeof options.body !== 'string' ? JSON.stringify(options.body) : options.body,
    });
    const setCookie = response.headers.get('set-cookie');
    if (setCookie) cookie = setCookie.split(';')[0];
    const data = await response.json().catch(() => ({}));
    return { response, data };
  };
}

test('full customer flow: products, account, cart, wishlist, checkout and tracking', async (t) => {
  const base = await startServer(t);
  const request = client(base);

  let result = await request('/api/health');
  assert.equal(result.response.status, 200);
  assert.equal(result.data.ok, true);

  result = await request('/api/products?category=roses');
  assert.equal(result.response.status, 200);
  assert.ok(result.data.products.length >= 1);
  assert.ok(result.data.products.every((product) => product.category === 'roses'));

  result = await request('/api/products?search=Rose%20Bouquet');
  const product = result.data.products[0];
  assert.equal(product.name, 'Rose Bouquet');
  const startingStock = product.stock;

  result = await request('/api/cart/items', { method: 'POST', body: { productId: product.id, quantity: 2 } });
  assert.equal(result.response.status, 201);
  assert.equal(result.data.cart.count, 2);
  assert.equal(result.data.cart.subtotal, 91.98);

  result = await request('/api/wishlist/toggle', { method: 'POST', body: { productId: product.id } });
  assert.equal(result.data.saved, true);
  assert.equal(result.data.wishlist.count, 1);

  result = await request('/api/auth/register', {
    method: 'POST',
    body: { name: 'Test Customer', email: 'customer@example.com', password: 'Password123!' },
  });
  assert.equal(result.response.status, 201);
  assert.equal(result.data.user.email, 'customer@example.com');

  // Guest cart and wishlist merge into the new account.
  result = await request('/api/cart');
  assert.equal(result.data.cart.count, 2);
  result = await request('/api/wishlist');
  assert.equal(result.data.wishlist.count, 1);

  result = await request('/api/auth/profile', {
    method: 'PATCH',
    body: { phone: '+966500000000', city: 'Riyadh', address: 'Test street', postalCode: '12345' },
  });
  assert.equal(result.data.user.city, 'Riyadh');

  result = await request('/api/orders', {
    method: 'POST',
    body: {
      name: 'Test Customer', email: 'customer@example.com', phone: '+966500000000',
      city: 'Riyadh', address: 'Test street', postalCode: '12345',
      deliveryMethod: 'delivery_company', deliveryCompany: 'SMSA',
      paymentMethod: 'cash_on_delivery', anonymousGift: true, giftMessage: 'Happy day!',
    },
  });
  assert.equal(result.response.status, 201);
  assert.match(result.data.order.code, /^BH-\d{8}-[A-F0-9]{6}$/);
  assert.equal(result.data.order.totals.subtotal, 91.98);
  assert.equal(result.data.order.totals.delivery, 20);
  assert.equal(result.data.order.totals.total, 111.98);
  assert.equal(result.data.order.items[0].quantity, 2);
  const code = result.data.order.code;

  result = await request('/api/cart');
  assert.equal(result.data.cart.count, 0);

  result = await request(`/api/products/${product.id}`);
  assert.equal(result.data.product.stock, startingStock - 2);

  result = await request(`/api/orders/track?code=${code}&email=customer%40example.com`);
  assert.equal(result.response.status, 200);
  assert.equal(result.data.order.code, code);

  result = await request('/api/orders');
  assert.equal(result.data.orders.length, 1);

  result = await request('/api/contact', {
    method: 'POST',
    body: { name: 'Test Customer', email: 'customer@example.com', message: 'Please help with my order.' },
  });
  assert.equal(result.response.status, 201);
});

test('admin can manage products and orders; customers cannot', async (t) => {
  const base = await startServer(t);
  const customer = client(base);
  const admin = client(base);

  let result = await customer('/api/admin/stats');
  assert.equal(result.response.status, 401);

  result = await customer('/api/auth/register', {
    method: 'POST',
    body: { name: 'Customer', email: 'person@example.com', password: 'Password123!' },
  });
  assert.equal(result.response.status, 201);
  result = await customer('/api/admin/stats');
  assert.equal(result.response.status, 403);

  result = await admin('/api/auth/login', {
    method: 'POST',
    body: {
      email: process.env.ADMIN_EMAIL || 'admin@bloomhaven.local',
      password: process.env.ADMIN_PASSWORD || 'Admin123!',
    },
  });
  assert.equal(result.response.status, 200);
  assert.equal(result.data.user.role, 'admin');

  result = await admin('/api/admin/stats');
  assert.equal(result.response.status, 200);
  assert.equal(result.data.stats.products, 9);

  result = await admin('/api/admin/products', {
    method: 'POST',
    body: {
      name: 'Test Tulips', category: 'seasonal', description: 'A test product.',
      price: 64.5, compareAtPrice: 79, stock: 7, imageUrl: 'images/img-2.jpg', featured: true,
    },
  });
  assert.equal(result.response.status, 201);
  const productId = result.data.product.id;

  result = await admin(`/api/admin/products/${productId}`, {
    method: 'PATCH', body: { stock: 6, price: 59.99 },
  });
  assert.equal(result.data.product.stock, 6);
  assert.equal(result.data.product.price, 59.99);

  result = await customer('/api/cart/items', { method: 'POST', body: { productId, quantity: 1 } });
  assert.equal(result.response.status, 201);
  result = await customer('/api/orders', {
    method: 'POST',
    body: {
      name: 'Customer', email: 'person@example.com', phone: '+966500000000', city: 'Riyadh',
      address: 'Test street', deliveryMethod: 'branch_pickup', branch: 'Riyadh',
      paymentMethod: 'card_on_delivery',
    },
  });
  assert.equal(result.response.status, 201);
  const orderId = result.data.order.id;

  result = await admin(`/api/admin/orders/${orderId}`, {
    method: 'PATCH', body: { status: 'preparing', paymentStatus: 'paid' },
  });
  assert.equal(result.data.order.status, 'preparing');
  assert.equal(result.data.order.paymentStatus, 'paid');

  result = await admin(`/api/admin/products/${productId}`, { method: 'DELETE' });
  assert.equal(result.data.archived, true);
  result = await customer(`/api/products/${productId}`);
  assert.equal(result.response.status, 404);
});

test('validation and stock limits are enforced by the server', async (t) => {
  const base = await startServer(t);
  const request = client(base);

  let result = await request('/api/auth/register', {
    method: 'POST', body: { name: 'Short Password', email: 'short@example.com', password: '123' },
  });
  assert.equal(result.response.status, 400);

  result = await request('/api/products?search=Rose%20Gift%20Box');
  const product = result.data.products[0];
  result = await request('/api/cart/items', {
    method: 'POST', body: { productId: product.id, quantity: product.stock + 1 },
  });
  assert.equal(result.response.status, 409);

  result = await request('/api/orders', {
    method: 'POST',
    body: {
      name: 'No Cart', email: 'nocart@example.com', phone: '+966500000000', city: 'Riyadh',
      address: 'Test street', deliveryMethod: 'branch_pickup', branch: 'Riyadh',
      paymentMethod: 'cash_on_delivery',
    },
  });
  assert.equal(result.response.status, 400);
  assert.equal(result.data.error.code, 'empty_cart');
});

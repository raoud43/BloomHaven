# BloomHaven 🌸

BloomHaven is a full-stack online flower shop. The storefront is connected to a Node.js REST API and a SQLite database, so products, stock, accounts, carts, wishlists, orders, reviews and contact messages are stored on the server instead of in browser `localStorage`.

## Features

### Customer storefront
- Live product catalog with search, category filters, price ranges and sorting
- Product stock and discount labels from the database
- Guest cart and wishlist that merge into the account after sign-in
- Customer registration, sign-in, profile editing and order history
- Checkout with branch pickup or delivery company
- Anonymous gift option with a gift message
- Cash/card on delivery and bank-transfer payment choices
- Server-calculated totals, VAT-included pricing and stock reservation
- Order tracking by order code + email
- Reviews and contact messages saved in the database

### Owner dashboard (`admin.html`)
- Revenue, order, customer, product, low-stock and message statistics
- Add, edit and archive products
- Update order and payment statuses
- Cancelling an order returns its stock
- Read and update customer-message statuses

## Tech stack

- **Frontend:** HTML, CSS and vanilla JavaScript
- **Backend:** Node.js built-in HTTP server (no runtime dependencies)
- **Database:** SQLite through Node's built-in `node:sqlite`
- **Authentication:** HttpOnly session cookies and salted `scrypt` password hashes
- **Tests:** Node's built-in test runner with real HTTP requests

> Node.js 22.5 or newer is required because the database uses `node:sqlite`.

## Run locally

```bash
npm start
```

Then open:

```text
http://127.0.0.1:3000
```

For automatic restarts while developing:

```bash
npm run dev
```

The database is created automatically at `data/bloomhaven.db`, and the original nine products are seeded on first run.

## Demo admin account

For local development only:

```text
Email:    admin@bloomhaven.local
Password: Admin123!
```

Before deploying, set your own admin credentials and production mode:

```bash
NODE_ENV=production \
ADMIN_EMAIL=owner@example.com \
ADMIN_PASSWORD='replace-with-a-strong-password' \
PORT=3000 \
npm start
```

In production mode the demo admin is not created unless `ALLOW_DEMO_ADMIN=true` is explicitly set. If the admin user already exists in the database, changing `ADMIN_PASSWORD` does not reset that user's password.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port |
| `HOST` | `127.0.0.1` | Bind address |
| `DATABASE_PATH` | `data/bloomhaven.db` | SQLite database file |
| `ADMIN_EMAIL` | `admin@bloomhaven.local` | Seeded admin email |
| `ADMIN_PASSWORD` | Demo password outside production | Seeded admin password |
| `NODE_ENV` | unset | Set to `production` when deploying |

## Tests

```bash
npm test
```

The integration tests use a temporary database and verify:

1. Product search/filtering, guest cart and wishlist
2. Registration and guest-data merging
3. Profile update, checkout totals, stock decrement and order tracking
4. Admin authorization, product management and order updates
5. Server-side validation and stock limits

## API overview

| Area | Endpoints |
| --- | --- |
| Health | `GET /api/health` |
| Products | `GET /api/products`, `GET /api/products/:id`, `GET /api/categories` |
| Auth | `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`, `PATCH /api/auth/profile` |
| Cart | `GET /api/cart`, `POST /api/cart/items`, `PATCH/DELETE /api/cart/items/:productId` |
| Wishlist | `GET /api/wishlist`, `POST /api/wishlist/toggle`, `DELETE /api/wishlist/:productId` |
| Orders | `POST /api/orders`, `GET /api/orders`, `GET /api/orders/track?code=...&email=...` |
| Reviews/contact | `GET/POST /api/reviews`, `POST /api/contact` |
| Admin | `GET /api/admin/stats`, product CRUD under `/api/admin/products`, orders under `/api/admin/orders`, messages under `/api/admin/messages` |

## Project structure

```text
BloomHaven/
├── index.html              # Storefront
├── checkout.html           # Checkout
├── profile.html            # Account, orders and wishlist
├── track-order.html        # Public order tracking
├── admin.html              # Owner dashboard
├── css/style.css           # Shared design system
├── js/
│   ├── app.js              # API client, auth modal, cart/wishlist drawers
│   ├── home.js
│   ├── checkout.js
│   ├── profile.js
│   ├── track.js
│   └── admin.js
├── server.js               # Server entry point
├── src/
│   ├── app.js              # REST API and static file server
│   ├── db.js               # SQLite schema and seed data
│   └── security.js         # Password and session-token helpers
├── tests/api.test.js       # Integration tests
└── data/                   # Local SQLite database (ignored by Git)
```

## Payment note

This version intentionally does **not** collect card numbers. It supports cash on delivery, card on delivery and bank transfer. Online card/Apple Pay payments should be added through a regulated payment provider such as Moyasar, Tap, HyperPay or Stripe, using that provider's hosted checkout or tokenization flow.

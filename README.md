<div align="center">

# 🌸 BloomHaven

### A full-stack online flower shop — storefront, REST API, database and owner dashboard in one lightweight Node.js app.

[![Live Demo](https://img.shields.io/badge/🌐_Live_Demo-bloomhaven--pc70.onrender.com-e91e63?style=for-the-badge)](https://bloomhaven-pc70.onrender.com)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D22.5-339933?style=for-the-badge&logo=node.js&logoColor=white)](https://nodejs.org)
[![SQLite](https://img.shields.io/badge/SQLite-node%3Asqlite-003B57?style=for-the-badge&logo=sqlite&logoColor=white)](https://www.sqlite.org)
[![Tests](https://img.shields.io/badge/Tests-3%2F3_passing-brightgreen?style=for-the-badge)](#-testing)
[![Dependencies](https://img.shields.io/badge/Runtime_dependencies-0-blueviolet?style=for-the-badge)](#-tech-stack)

**[🌐 Try the live demo](https://bloomhaven-pc70.onrender.com)** · [🛍️ Shop](https://bloomhaven-pc70.onrender.com/#products) · [📦 Track an order](https://bloomhaven-pc70.onrender.com/track-order.html) · [🛠️ Owner dashboard](https://bloomhaven-pc70.onrender.com/admin.html)

> ⏳ The demo runs on Render's free tier, so the first visit after a quiet period can take ~30–60 seconds to wake up.

![BloomHaven storefront](docs/screenshots/home.jpg)

</div>

---

## 📖 About

BloomHaven started as a static front-end prototype. It is now a complete full-stack application: the storefront talks to a **Node.js REST API** backed by a **SQLite database**, so products, stock, accounts, carts, wishlists, orders, reviews and contact messages all live on the server — not in browser `localStorage`.

The whole backend runs on Node's built-in modules only (`node:http`, `node:sqlite`, `node:crypto`): **zero runtime dependencies**, nothing to install, and money is stored as integer halalas to avoid floating-point rounding errors.

## ✨ Features

### 🛍️ Customer storefront
- Live product catalog from the database, with **search, category filters, price ranges and sorting**
- Real stock levels and discount labels on every product
- **Guest cart & wishlist** that merge into the customer's account after sign-in
- Registration, sign-in, profile editing and order history
- Checkout with **branch pickup or delivery company**, anonymous gift option + gift message
- Cash on delivery, card on delivery and bank-transfer payment choices
- **Server-calculated totals** (delivery fee, VAT-included pricing) and stock reservation inside a database transaction
- Order tracking by order code + email
- Reviews and contact messages saved to the database

### 🛠️ Owner dashboard (`admin.html`)
- Revenue, orders, pending orders, products, customers, low-stock and new-message statistics
- Add, edit and archive products
- Update order and payment statuses — cancelling an order returns its stock
- Read and update customer-message statuses
- Admin-only API authorization (customers get `403`, signed-out visitors get `401`)

## 📸 Screenshots

<sub>Screenshots use the seeded demo catalog and a demo order.</sub>

| Product catalog | Cart drawer |
| --- | --- |
| ![Product catalog with search and filters](docs/screenshots/catalog.jpg) | ![Shopping cart drawer](docs/screenshots/cart.jpg) |

| Checkout | Order tracking |
| --- | --- |
| ![Checkout page](docs/screenshots/checkout.jpg) | ![Order tracking page](docs/screenshots/track-order.jpg) |

![Owner dashboard with store statistics](docs/screenshots/admin.jpg)

## 🧰 Tech stack

| Layer | Technology |
| --- | --- |
| Frontend | HTML, CSS, vanilla JavaScript (responsive, no framework) |
| Backend | Node.js built-in HTTP server — **no runtime dependencies** |
| Database | SQLite via Node's built-in `node:sqlite` |
| Authentication | HttpOnly session cookies, salted `scrypt` password hashes |
| Money | Integer halalas (1 SAR = 100 halalas) |
| Tests | Node's built-in test runner, real HTTP integration tests |
| Deployment | Render (free tier) with `render.yaml` blueprint |

> Node.js **22.5 or newer** is required because the database uses `node:sqlite`. The Render deployment uses Node 24.

## 🚀 Getting started

```bash
git clone https://github.com/raoud43/BloomHaven.git
cd BloomHaven
git checkout feature/full-stack-backend
npm start
```

Then open <http://127.0.0.1:3000>. The database is created automatically at `data/bloomhaven.db`, and the original nine products are seeded on first run.

For automatic restarts while developing:

```bash
npm run dev
```

### Demo admin account (local development only)

```text
Email:    admin@bloomhaven.local
Password: Admin123!
```

Before deploying anywhere real, set your own admin credentials and production mode:

```bash
NODE_ENV=production \
ADMIN_EMAIL=owner@example.com \
ADMIN_PASSWORD='choose-a-strong-password' \
PORT=3000 \
npm start
```

In production mode the demo admin is not created unless `ALLOW_DEMO_ADMIN=true` is explicitly set. If the admin user already exists in the database, changing `ADMIN_PASSWORD` does not reset that user's password.

## ⚙️ Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port |
| `HOST` | `127.0.0.1` | Bind address (`0.0.0.0` on hosting platforms) |
| `DATABASE_PATH` | `data/bloomhaven.db` | SQLite database file |
| `ADMIN_EMAIL` | `admin@bloomhaven.local` | Seeded admin email |
| `ADMIN_PASSWORD` | Demo password outside production | Seeded admin password |
| `NODE_ENV` | unset | Set to `production` when deploying |

## ☁️ Deployment (Render)

The live demo — **<https://bloomhaven-pc70.onrender.com>** — is deployed on Render's free tier from the `feature/full-stack-backend` branch. Every push to that branch runs the test suite (`npm test`) as the build step, then starts the app with `npm start` and health-checks `GET /api/health`. The `render.yaml` blueprint in this repo captures the full setup, including a Render-generated admin password.

> ⚠️ **Free-tier note:** Render's free filesystem is ephemeral, so the SQLite database is recreated and reseeded after redeploys/restarts — accounts and orders do not persist, and the service sleeps when idle. That makes this deployment great for demos and portfolio use. For real orders, point `DATABASE_PATH` at a persistent disk or migrate to Postgres.

## 🧪 Testing

```bash
npm test
```

The integration tests run against a temporary database with real HTTP requests and verify:

1. Product search/filtering, guest cart and wishlist
2. Registration and guest-data merging into the account
3. Profile update, checkout totals, stock decrement and order tracking
4. Admin authorization, product management and order updates
5. Server-side validation and stock limits

## 🔌 API overview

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

## 🗂️ Project structure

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
│   ├── home.js             # Catalog, search and filters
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
├── docs/screenshots/       # README screenshots
├── render.yaml             # Render deployment blueprint
└── data/                   # Local SQLite database (ignored by Git)
```

## 💳 Payment note

This version intentionally does **not** collect card numbers. It supports cash on delivery, card on delivery and bank transfer. Online card/Apple Pay payments should be added through a regulated payment provider such as Moyasar, Tap, HyperPay or Stripe, using that provider's hosted checkout or tokenization flow.

## 🗺️ Roadmap

- [ ] Persistent production database (Postgres)
- [ ] Online payments via a Saudi payment provider (Moyasar / Tap)
- [ ] Arabic RTL interface
- [ ] Product detail pages and image uploads in the dashboard
- [ ] Email order confirmations

---

<div align="center">

**🌸 [Open the live demo](https://bloomhaven-pc70.onrender.com)** · Built with Node.js + SQLite · Deployed on Render

</div>

(() => {
  const state = { user: null, cart: { items: [], count: 0, subtotal: 0 }, wishlist: { items: [], count: 0 } };

  const money = (value) => `${Number(value || 0).toFixed(2)} SAR`;
  const escapeHtml = (value) => String(value ?? '')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#039;');

  async function api(path, options = {}) {
    const response = await fetch(path, {
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
      ...options,
      body: options.body && typeof options.body !== 'string' ? JSON.stringify(options.body) : options.body,
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error?.message || 'Something went wrong. Please try again.');
    return data;
  }

  let toastTimer;
  function toast(message) {
    let element = document.querySelector('.toast');
    if (!element) {
      element = document.createElement('div');
      element.className = 'toast';
      element.setAttribute('role', 'status');
      document.body.appendChild(element);
    }
    element.textContent = message;
    element.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => element.classList.remove('show'), 3200);
  }

  function injectChrome() {
    if (document.querySelector('#cartDrawer')) return;
    document.body.insertAdjacentHTML('beforeend', `
      <div class="drawer-backdrop" id="drawerBackdrop"></div>
      <aside class="drawer" id="cartDrawer" aria-label="Shopping cart">
        <div class="drawer-header"><h2>Your cart</h2><button class="icon-button" data-close-drawer aria-label="Close cart">×</button></div>
        <div class="drawer-body" id="cartDrawerBody"></div>
        <div class="drawer-footer" id="cartDrawerFooter"></div>
      </aside>
      <aside class="drawer" id="wishlistDrawer" aria-label="Wishlist">
        <div class="drawer-header"><h2>Your wishlist</h2><button class="icon-button" data-close-drawer aria-label="Close wishlist">×</button></div>
        <div class="drawer-body" id="wishlistDrawerBody"></div>
      </aside>
      <div class="modal-backdrop" id="authBackdrop"></div>
      <div class="modal" id="authModal" role="dialog" aria-modal="true" aria-labelledby="authTitle">
        <div class="modal-card">
          <div class="modal-head">
            <div><div class="eyebrow">BloomHaven account</div><h2 id="authTitle">Welcome back</h2></div>
            <button class="icon-button" id="closeAuth" aria-label="Close sign in">×</button>
          </div>
          <div class="tabs">
            <button class="tab active" type="button" data-auth-tab="login">Sign in</button>
            <button class="tab" type="button" data-auth-tab="register">Create account</button>
          </div>
          <div class="alert error" id="authError" hidden></div>
          <form id="loginForm" class="stack">
            <div class="field"><label for="loginEmail">Email</label><input class="input" id="loginEmail" type="email" autocomplete="email" required></div>
            <div class="field"><label for="loginPassword">Password</label><input class="input" id="loginPassword" type="password" autocomplete="current-password" required></div>
            <button class="btn full" type="submit">Sign in</button>
            <p class="form-note">Demo admin: admin@bloomhaven.local / Admin123!</p>
          </form>
          <form id="registerForm" class="stack" hidden>
            <div class="field"><label for="registerName">Full name</label><input class="input" id="registerName" autocomplete="name" required></div>
            <div class="field"><label for="registerEmail">Email</label><input class="input" id="registerEmail" type="email" autocomplete="email" required></div>
            <div class="field"><label for="registerPassword">Password</label><input class="input" id="registerPassword" type="password" autocomplete="new-password" minlength="8" required></div>
            <button class="btn full" type="submit">Create account</button>
          </form>
        </div>
      </div>
    `);
  }

  function updateBadges() {
    const cartBadge = document.querySelector('#cartBadge');
    const wishlistBadge = document.querySelector('#wishlistBadge');
    if (cartBadge) { cartBadge.textContent = state.cart.count; cartBadge.hidden = state.cart.count === 0; }
    if (wishlistBadge) { wishlistBadge.textContent = state.wishlist.count; wishlistBadge.hidden = state.wishlist.count === 0; }
    const account = document.querySelector('#accountLink');
    if (account) account.textContent = state.user ? state.user.name.split(' ')[0] : 'Sign in';
    document.querySelectorAll('[data-admin-link]').forEach((link) => { link.hidden = state.user?.role !== 'admin'; });
    document.dispatchEvent(new CustomEvent('bloomhaven:state', { detail: state }));
  }

  function renderCart() {
    const body = document.querySelector('#cartDrawerBody');
    const footer = document.querySelector('#cartDrawerFooter');
    if (!body || !footer) return;
    if (!state.cart.items.length) {
      body.innerHTML = '<div class="empty-state"><span class="big">🌸</span><strong>Your cart is empty</strong><p>Add a bouquet and it will appear here.</p></div>';
      footer.innerHTML = '<a class="btn full" href="index.html#products">Browse flowers</a>';
      return;
    }
    body.innerHTML = state.cart.items.map(({ product, quantity, lineTotal }) => `
      <div class="line-item">
        <img src="${escapeHtml(product.imageUrl)}" alt="${escapeHtml(product.name)}">
        <div>
          <h4>${escapeHtml(product.name)}</h4>
          <p>${money(product.price)} each</p>
          <div class="qty-control">
            <button type="button" data-cart-qty="${product.id}" data-qty="${quantity - 1}" aria-label="Decrease quantity">−</button>
            <span>${quantity}</span>
            <button type="button" data-cart-qty="${product.id}" data-qty="${quantity + 1}" aria-label="Increase quantity">+</button>
          </div>
        </div>
        <div><strong>${money(lineTotal)}</strong><br><button class="text-button" type="button" data-cart-remove="${product.id}">Remove</button></div>
      </div>`).join('');
    footer.innerHTML = `
      <div class="summary-row"><span>Subtotal</span><strong>${money(state.cart.subtotal)}</strong></div>
      <p class="form-note">Delivery and VAT-included total are calculated at checkout.</p>
      <a class="btn full" href="checkout.html">Continue to checkout</a>`;
  }

  function renderWishlist() {
    const body = document.querySelector('#wishlistDrawerBody');
    if (!body) return;
    if (!state.wishlist.items.length) {
      body.innerHTML = '<div class="empty-state"><span class="big">♡</span><strong>No saved flowers yet</strong><p>Tap the heart on a product to save it here.</p></div>';
      return;
    }
    body.innerHTML = state.wishlist.items.map((product) => `
      <div class="line-item">
        <img src="${escapeHtml(product.imageUrl)}" alt="${escapeHtml(product.name)}">
        <div><h4>${escapeHtml(product.name)}</h4><p>${money(product.price)}</p>
        <button class="btn small" type="button" data-wishlist-add="${product.id}" ${product.stock ? '' : 'disabled'}>${product.stock ? 'Add to cart' : 'Out of stock'}</button></div>
        <button class="text-button" type="button" data-wishlist-remove="${product.id}">Remove</button>
      </div>`).join('');
  }

  async function refresh() {
    const [me, cart, wishlist] = await Promise.all([
      api('/api/auth/me'), api('/api/cart'), api('/api/wishlist'),
    ]);
    state.user = me.user;
    state.cart = cart.cart;
    state.wishlist = wishlist.wishlist;
    updateBadges(); renderCart(); renderWishlist();
    return state;
  }

  function openDrawer(id) {
    injectChrome();
    document.querySelector('#drawerBackdrop')?.classList.add('open');
    document.querySelector(id)?.classList.add('open');
    document.body.style.overflow = 'hidden';
  }
  function closeDrawers() {
    document.querySelector('#drawerBackdrop')?.classList.remove('open');
    document.querySelectorAll('.drawer.open').forEach((drawer) => drawer.classList.remove('open'));
    document.body.style.overflow = '';
  }
  function openAuth(tab = 'login') {
    injectChrome(); bindChrome();
    document.querySelector('#authBackdrop')?.classList.add('open');
    document.querySelector('#authModal')?.classList.add('open');
    switchAuthTab(tab);
  }
  function closeAuth() {
    document.querySelector('#authBackdrop')?.classList.remove('open');
    document.querySelector('#authModal')?.classList.remove('open');
  }
  function switchAuthTab(tab) {
    document.querySelectorAll('[data-auth-tab]').forEach((button) => button.classList.toggle('active', button.dataset.authTab === tab));
    document.querySelector('#loginForm').hidden = tab !== 'login';
    document.querySelector('#registerForm').hidden = tab !== 'register';
    document.querySelector('#authTitle').textContent = tab === 'login' ? 'Welcome back' : 'Join BloomHaven';
    document.querySelector('#authError').hidden = true;
  }

  async function addToCart(productId, quantity = 1) {
    const data = await api('/api/cart/items', { method: 'POST', body: { productId, quantity } });
    state.cart = data.cart; updateBadges(); renderCart(); toast('Added to cart 🌸');
  }
  async function toggleWishlist(productId) {
    const data = await api('/api/wishlist/toggle', { method: 'POST', body: { productId } });
    state.wishlist = data.wishlist; updateBadges(); renderWishlist();
    toast(data.saved ? 'Saved to wishlist ♡' : 'Removed from wishlist');
    return data.saved;
  }

  let chromeBound = false;
  function bindChrome() {
    if (chromeBound) return;
    chromeBound = true;
    document.addEventListener('click', async (event) => {
      const target = event.target.closest('button, a');
      if (!target) return;
      try {
        if (target.id === 'cartButton') { event.preventDefault(); await refresh(); openDrawer('#cartDrawer'); }
        if (target.id === 'wishlistButton') { event.preventDefault(); await refresh(); openDrawer('#wishlistDrawer'); }
        if (target.id === 'accountLink') {
          event.preventDefault();
          if (state.user) window.location.href = 'profile.html'; else openAuth();
        }
        if (target.id === 'menuButton') document.querySelector('.main-nav')?.classList.toggle('open');
        if (target.hasAttribute('data-close-drawer') || target.id === 'drawerBackdrop') closeDrawers();
        if (target.id === 'closeAuth' || target.id === 'authBackdrop') closeAuth();
        if (target.dataset.authTab) switchAuthTab(target.dataset.authTab);
        if (target.dataset.cartQty) {
          const data = await api(`/api/cart/items/${target.dataset.cartQty}`, { method: 'PATCH', body: { quantity: Number(target.dataset.qty) } });
          state.cart = data.cart; updateBadges(); renderCart();
        }
        if (target.dataset.cartRemove) {
          const data = await api(`/api/cart/items/${target.dataset.cartRemove}`, { method: 'DELETE' });
          state.cart = data.cart; updateBadges(); renderCart();
        }
        if (target.dataset.wishlistRemove) {
          const data = await api(`/api/wishlist/${target.dataset.wishlistRemove}`, { method: 'DELETE' });
          state.wishlist = data.wishlist; updateBadges(); renderWishlist();
          document.dispatchEvent(new CustomEvent('bloomhaven:wishlist-changed'));
        }
        if (target.dataset.wishlistAdd) await addToCart(Number(target.dataset.wishlistAdd));
      } catch (error) { toast(error.message); }
    });

    document.addEventListener('submit', async (event) => {
      if (!['loginForm', 'registerForm'].includes(event.target.id)) return;
      event.preventDefault();
      const errorBox = document.querySelector('#authError');
      errorBox.hidden = true;
      try {
        if (event.target.id === 'loginForm') {
          await api('/api/auth/login', { method: 'POST', body: {
            email: document.querySelector('#loginEmail').value,
            password: document.querySelector('#loginPassword').value,
          }});
        } else {
          await api('/api/auth/register', { method: 'POST', body: {
            name: document.querySelector('#registerName').value,
            email: document.querySelector('#registerEmail').value,
            password: document.querySelector('#registerPassword').value,
          }});
        }
        await refresh(); closeAuth(); toast(`Welcome, ${state.user.name.split(' ')[0]} 🌸`);
        document.dispatchEvent(new CustomEvent('bloomhaven:auth-changed', { detail: state.user }));
      } catch (error) {
        errorBox.textContent = error.message;
        errorBox.hidden = false;
      }
    });
  }

  document.addEventListener('DOMContentLoaded', async () => {
    injectChrome(); bindChrome();
    try { await refresh(); } catch { /* API errors are shown by page actions. */ }
  });

  window.BloomHaven = { api, money, escapeHtml, toast, refresh, addToCart, toggleWishlist, openAuth, openDrawer, state };
})();

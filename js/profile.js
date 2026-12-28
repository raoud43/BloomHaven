(() => {
  const { api, money, escapeHtml, toast, refresh, openAuth, addToCart, state } = window.BloomHaven;
  const $ = (selector) => document.querySelector(selector);

  function renderWishlist() {
    const container = $('#profileWishlist');
    if (!state.wishlist.items.length) {
      container.innerHTML = '<p class="muted">No saved flowers yet.</p>';
      return;
    }
    container.innerHTML = state.wishlist.items.map((product) => `
      <div class="line-item">
        <img src="${escapeHtml(product.imageUrl)}" alt="${escapeHtml(product.name)}">
        <div><h4>${escapeHtml(product.name)}</h4><p>${money(product.price)}</p></div>
        <button class="btn small" type="button" data-profile-add="${product.id}" ${product.stock ? '' : 'disabled'}>Add</button>
      </div>`).join('');
  }

  async function loadOrders() {
    const container = $('#ordersList');
    try {
      const { orders } = await api('/api/orders');
      if (!orders.length) {
        container.innerHTML = '<div class="empty-state"><span class="big">🧺</span><strong>No orders yet</strong><p>Your confirmed orders will appear here.</p></div>';
        return;
      }
      container.innerHTML = orders.map((order) => `
        <article class="order-card">
          <div class="order-top">
            <div><strong>${escapeHtml(order.code)}</strong><div class="muted small">${new Date(`${order.createdAt.replace(' ', 'T')}Z`).toLocaleString()}</div></div>
            <span class="status-pill ${escapeHtml(order.status)}">${escapeHtml(order.status)}</span>
          </div>
          <p>${order.items.map((item) => `${escapeHtml(item.name)} × ${item.quantity}`).join(', ')}</p>
          <div class="summary-row"><span>Total</span><strong>${money(order.totals.total)}</strong></div>
          <a class="text-button" href="track-order.html?code=${encodeURIComponent(order.code)}&email=${encodeURIComponent(order.customer.email)}">Track this order →</a>
        </article>`).join('');
    } catch (error) {
      container.innerHTML = `<div class="alert error">${escapeHtml(error.message)}</div>`;
    }
  }

  async function render() {
    const signedIn = Boolean(state.user);
    $('#signedOut').hidden = signedIn;
    $('#signedIn').hidden = !signedIn;
    if (!signedIn) return;
    $('#profileAvatar').textContent = state.user.name.charAt(0).toUpperCase();
    $('#profileName').textContent = state.user.name;
    $('#profileEmail').textContent = state.user.email;
    $('#profileRole').textContent = state.user.role;
    $('#profileFullName').value = state.user.name || '';
    $('#profilePhone').value = state.user.phone || '';
    $('#profileCity').value = state.user.city || '';
    $('#profilePostal').value = state.user.postalCode || '';
    $('#profileAddress').value = state.user.address || '';
    $('#adminAction').hidden = state.user.role !== 'admin';
    renderWishlist();
    await loadOrders();
  }

  document.addEventListener('DOMContentLoaded', async () => {
    await refresh().catch(() => {});
    await render();
    document.addEventListener('bloomhaven:auth-changed', render);
    document.addEventListener('bloomhaven:state', () => { if (state.user) renderWishlist(); });

    $('#profileSignIn').addEventListener('click', () => openAuth('login'));
    $('#profileRegister').addEventListener('click', () => openAuth('register'));

    $('#profileForm').addEventListener('submit', async (event) => {
      event.preventDefault();
      $('#profileSuccess').hidden = true;
      $('#profileError').hidden = true;
      try {
        await api('/api/auth/profile', { method: 'PATCH', body: {
          name: $('#profileFullName').value,
          phone: $('#profilePhone').value,
          city: $('#profileCity').value,
          postalCode: $('#profilePostal').value,
          address: $('#profileAddress').value,
        }});
        await refresh();
        $('#profileSuccess').hidden = false;
        await render();
      } catch (error) {
        $('#profileError').textContent = error.message;
        $('#profileError').hidden = false;
      }
    });

    $('#logoutButton').addEventListener('click', async () => {
      await api('/api/auth/logout', { method: 'POST', body: {} });
      await refresh();
      await render();
      toast('Signed out');
    });

    $('#profileWishlist').addEventListener('click', async (event) => {
      const button = event.target.closest('[data-profile-add]');
      if (!button) return;
      try { await addToCart(Number(button.dataset.profileAdd)); } catch (error) { toast(error.message); }
    });
  });
})();

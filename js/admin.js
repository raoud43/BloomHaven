(() => {
  const { api, money, escapeHtml, toast, refresh, openAuth, state } = window.BloomHaven;
  const $ = (selector) => document.querySelector(selector);
  let products = [];

  function showError(error) {
    $('#adminError').textContent = error.message;
    $('#adminError').hidden = false;
  }

  async function loadStats() {
    const { stats } = await api('/api/admin/stats');
    $('#statsGrid').innerHTML = [
      ['Revenue', money(stats.revenue)], ['Orders', stats.orders],
      ['Pending orders', stats.pendingOrders], ['Products', stats.products],
      ['Customers', stats.customers], ['Low stock', stats.lowStock],
      ['New messages', stats.newMessages], ['Currency', stats.currency],
    ].map(([label, value]) => `<article class="stat-card"><span>${label}</span><strong>${escapeHtml(value)}</strong></article>`).join('');
  }

  async function loadProducts() {
    const data = await api('/api/admin/products');
    products = data.products;
    $('#adminProductRows').innerHTML = products.map((product) => `
      <tr>
        <td><div class="table-product"><img src="${escapeHtml(product.imageUrl)}" alt=""><span><strong>${escapeHtml(product.name)}</strong><br><span class="muted small">${escapeHtml(product.description)}</span></span></div></td>
        <td>${escapeHtml(product.category)}</td><td>${money(product.price)}</td><td>${product.stock}</td>
        <td><span class="status-pill">${product.active ? 'active' : 'archived'}</span></td>
        <td><button class="text-button" type="button" data-edit-product="${product.id}">Edit</button>
        ${product.active ? `<button class="text-button" type="button" data-archive-product="${product.id}">Archive</button>` : ''}</td>
      </tr>`).join('');
  }

  async function loadOrders() {
    const status = $('#orderStatusFilter').value;
    const { orders } = await api(`/api/admin/orders${status ? `?status=${encodeURIComponent(status)}` : ''}`);
    $('#adminOrderRows').innerHTML = orders.map((order) => `
      <tr>
        <td><strong>${escapeHtml(order.code)}</strong><br><span class="muted small">${escapeHtml(order.createdAt)}</span></td>
        <td>${escapeHtml(order.customer.name)}<br><span class="muted small">${escapeHtml(order.customer.email)}<br>${escapeHtml(order.customer.phone)}</span></td>
        <td>${order.items.map((item) => `${escapeHtml(item.name)} × ${item.quantity}`).join('<br>')}</td>
        <td>${money(order.totals.total)}</td>
        <td>${escapeHtml(order.paymentMethod.replaceAll('_', ' '))}<br>
          <select class="inline-select" data-payment-order="${order.id}">
            ${['pending', 'paid', 'refunded'].map((value) => `<option ${value === order.paymentStatus ? 'selected' : ''}>${value}</option>`).join('')}
          </select></td>
        <td><select class="inline-select" data-status-order="${order.id}">
          ${['pending', 'confirmed', 'preparing', 'shipped', 'delivered', 'cancelled']
            .map((value) => `<option ${value === order.status ? 'selected' : ''}>${value}</option>`).join('')}
        </select></td>
      </tr>`).join('') || '<tr><td colspan="6">No orders found.</td></tr>';
  }

  async function loadMessages() {
    const { messages } = await api('/api/admin/messages');
    $('#adminMessageList').innerHTML = messages.map((message) => `
      <article class="card">
        <div class="order-top"><div><strong>${escapeHtml(message.name)}</strong>
          <div class="muted small">${escapeHtml(message.email)} ${message.phone ? `· ${escapeHtml(message.phone)}` : ''} · ${escapeHtml(message.createdAt)}</div></div>
          <select class="inline-select" data-message-status="${message.id}">
            ${['new', 'read', 'replied'].map((value) => `<option ${value === message.status ? 'selected' : ''}>${value}</option>`).join('')}
          </select></div>
        <p>${escapeHtml(message.message)}</p>
      </article>`).join('') || '<div class="empty-state">No customer messages yet.</div>';
  }

  async function loadAll() {
    $('#adminError').hidden = true;
    await Promise.all([loadStats(), loadProducts(), loadOrders(), loadMessages()]);
  }

  function fillProductForm(product = null) {
    $('#productForm').hidden = false;
    $('#productFormTitle').textContent = product ? `Edit ${product.name}` : 'Add product';
    $('#productId').value = product?.id || '';
    $('#productName').value = product?.name || '';
    $('#productCategory').value = product?.category || 'bouquets';
    $('#productPrice').value = product?.price ?? '';
    $('#productCompare').value = product?.compareAtPrice ?? '';
    $('#productStock').value = product?.stock ?? 10;
    $('#productImage').value = product?.imageUrl || 'images/img-1.jpg';
    $('#productDescription').value = product?.description || '';
    $('#productFeatured').checked = Boolean(product?.featured);
    $('#productActive').checked = product ? product.active : true;
    $('#productForm').scrollIntoView({ behavior: 'smooth' });
  }

  async function render() {
    const isAdmin = state.user?.role === 'admin';
    $('#adminLocked').hidden = isAdmin;
    $('#adminContent').hidden = !isAdmin;
    if (isAdmin) {
      try { await loadAll(); } catch (error) { showError(error); }
    }
  }

  document.addEventListener('DOMContentLoaded', async () => {
    await refresh().catch(() => {});
    await render();
    document.addEventListener('bloomhaven:auth-changed', render);
    $('#adminSignIn').addEventListener('click', () => openAuth('login'));
    $('#newProduct').addEventListener('click', () => fillProductForm());
    $('#cancelProduct').addEventListener('click', () => { $('#productForm').hidden = true; });
    $('#orderStatusFilter').addEventListener('change', () => loadOrders().catch(showError));

    $('#productForm').addEventListener('submit', async (event) => {
      event.preventDefault();
      const id = $('#productId').value;
      const body = {
        name: $('#productName').value,
        category: $('#productCategory').value,
        price: Number($('#productPrice').value),
        compareAtPrice: $('#productCompare').value === '' ? null : Number($('#productCompare').value),
        stock: Number($('#productStock').value),
        imageUrl: $('#productImage').value,
        description: $('#productDescription').value,
        featured: $('#productFeatured').checked,
        active: $('#productActive').checked,
      };
      try {
        await api(id ? `/api/admin/products/${id}` : '/api/admin/products', { method: id ? 'PATCH' : 'POST', body });
        $('#productForm').hidden = true;
        await Promise.all([loadStats(), loadProducts()]);
        toast('Product saved 🌸');
      } catch (error) { showError(error); }
    });

    document.addEventListener('click', async (event) => {
      const edit = event.target.closest('[data-edit-product]');
      const archive = event.target.closest('[data-archive-product]');
      try {
        if (edit) fillProductForm(products.find((product) => product.id === Number(edit.dataset.editProduct)));
        if (archive && window.confirm('Archive this product? It will disappear from the store.')) {
          await api(`/api/admin/products/${archive.dataset.archiveProduct}`, { method: 'DELETE' });
          await Promise.all([loadStats(), loadProducts()]);
          toast('Product archived');
        }
      } catch (error) { showError(error); }
    });

    document.addEventListener('change', async (event) => {
      try {
        if (event.target.dataset.statusOrder) {
          await api(`/api/admin/orders/${event.target.dataset.statusOrder}`, { method: 'PATCH', body: { status: event.target.value } });
          await Promise.all([loadStats(), loadOrders(), loadProducts()]);
          toast('Order status updated');
        }
        if (event.target.dataset.paymentOrder) {
          await api(`/api/admin/orders/${event.target.dataset.paymentOrder}`, { method: 'PATCH', body: { paymentStatus: event.target.value } });
          toast('Payment status updated');
        }
        if (event.target.dataset.messageStatus) {
          await api(`/api/admin/messages/${event.target.dataset.messageStatus}`, { method: 'PATCH', body: { status: event.target.value } });
          await loadStats();
          toast('Message updated');
        }
      } catch (error) { showError(error); }
    });
  });
})();

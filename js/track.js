(() => {
  const { api, money, escapeHtml } = window.BloomHaven;
  const $ = (selector) => document.querySelector(selector);
  const steps = [
    ['pending', '✓', 'Confirmed'],
    ['preparing', '🌸', 'Preparing'],
    ['shipped', '🚚', 'On its way'],
    ['delivered', '🏠', 'Delivered'],
  ];
  const progress = { pending: 0, confirmed: 0, preparing: 1, shipped: 2, delivered: 3, cancelled: -1 };

  function render(order) {
    const current = progress[order.status] ?? 0;
    $('#trackResult').innerHTML = `
      <hr>
      <div class="order-top">
        <div><h2>${escapeHtml(order.code)}</h2><p class="muted">Placed ${new Date(`${order.createdAt.replace(' ', 'T')}Z`).toLocaleString()}</p></div>
        <span class="status-pill ${escapeHtml(order.status)}">${escapeHtml(order.status)}</span>
      </div>
      ${order.status === 'cancelled'
        ? '<div class="alert error">This order was cancelled and its stock was returned.</div>'
        : `<div class="track-steps">${steps.map(([, icon, label], index) => `
            <div class="track-step ${index <= current ? 'done' : ''}"><div class="track-dot">${icon}</div>${label}</div>`).join('')}</div>`}
      <h3>Items</h3>
      ${order.items.map((item) => `
        <div class="line-item">
          <img src="${escapeHtml(item.imageUrl)}" alt="${escapeHtml(item.name)}">
          <div><h4>${escapeHtml(item.name)}</h4><p>${item.quantity} × ${money(item.unitPrice)}</p></div>
          <strong>${money(item.lineTotal)}</strong>
        </div>`).join('')}
      <div class="summary-row"><span>Delivery</span><strong>${order.totals.delivery ? money(order.totals.delivery) : 'Free'}</strong></div>
      <div class="summary-row"><span>VAT included</span><span>${money(order.totals.vatIncluded)}</span></div>
      <div class="summary-row total"><span>Total</span><span>${money(order.totals.total)}</span></div>
      <p class="muted">Delivery: ${escapeHtml(order.delivery.method.replaceAll('_', ' '))}
        ${order.delivery.branch ? `— ${escapeHtml(order.delivery.branch)} branch` : ''}
        ${order.delivery.company ? `— ${escapeHtml(order.delivery.company)}` : ''}<br>
        Payment: ${escapeHtml(order.paymentMethod.replaceAll('_', ' '))} (${escapeHtml(order.paymentStatus)})</p>`;
  }

  async function track(code, email) {
    $('#trackError').hidden = true;
    try {
      const params = new URLSearchParams({ code, email });
      const { order } = await api(`/api/orders/track?${params}`);
      render(order);
    } catch (error) {
      $('#trackResult').innerHTML = '';
      $('#trackError').textContent = error.message;
      $('#trackError').hidden = false;
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    const params = new URLSearchParams(window.location.search);
    let code = params.get('code') || '';
    let email = params.get('email') || '';
    if (!code) {
      try {
        const last = JSON.parse(sessionStorage.getItem('bloomhavenLastOrder') || '{}');
        code = last.code || ''; email = last.email || '';
      } catch { /* ignore */ }
    }
    $('#orderCode').value = code;
    $('#orderEmail').value = email;
    if (code && email) track(code, email);

    $('#trackForm').addEventListener('submit', (event) => {
      event.preventDefault();
      track($('#orderCode').value.trim(), $('#orderEmail').value.trim());
    });
  });
})();

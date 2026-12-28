(() => {
  const { api, money, escapeHtml, refresh, state } = window.BloomHaven;
  const $ = (selector) => document.querySelector(selector);

  function totals() {
    const subtotal = state.cart.subtotal;
    const method = document.querySelector('input[name="deliveryMethod"]:checked').value;
    const delivery = method === 'branch_pickup' || subtotal >= 200 ? 0 : 20;
    const total = subtotal + delivery;
    const vat = total * 15 / 115;
    return { subtotal, delivery, total, vat };
  }

  function renderSummary() {
    const container = $('#summaryItems');
    if (!state.cart.items.length) {
      container.innerHTML = '<div class="empty-state"><span class="big">🌸</span><strong>Your cart is empty</strong><p>Add flowers before checkout.</p></div>';
      $('#confirmOrder').disabled = true;
    } else {
      container.innerHTML = state.cart.items.map(({ product, quantity, lineTotal }) => `
        <div class="line-item">
          <img src="${escapeHtml(product.imageUrl)}" alt="${escapeHtml(product.name)}">
          <div><h4>${escapeHtml(product.name)}</h4><p>${quantity} × ${money(product.price)}</p></div>
          <strong>${money(lineTotal)}</strong>
        </div>`).join('');
      $('#confirmOrder').disabled = false;
    }
    const summary = totals();
    $('#summarySubtotal').textContent = money(summary.subtotal);
    $('#summaryDelivery').textContent = summary.delivery ? money(summary.delivery) : 'Free';
    $('#summaryVat').textContent = money(summary.vat);
    $('#summaryTotal').textContent = money(summary.total);
  }

  function syncDelivery() {
    const method = document.querySelector('input[name="deliveryMethod"]:checked').value;
    $('#branchField').hidden = method !== 'branch_pickup';
    $('#companyField').hidden = method !== 'delivery_company';
    renderSummary();
  }

  function prefill() {
    if (!state.user) return;
    $('#name').value ||= state.user.name || '';
    $('#email').value ||= state.user.email || '';
    $('#phone').value ||= state.user.phone || '';
    $('#city').value ||= state.user.city || '';
    $('#address').value ||= state.user.address || '';
    $('#postalCode').value ||= state.user.postalCode || '';
  }

  document.addEventListener('DOMContentLoaded', async () => {
    await refresh().catch(() => {});
    prefill(); syncDelivery();
    document.addEventListener('bloomhaven:state', () => { prefill(); renderSummary(); });

    document.querySelectorAll('input[name="deliveryMethod"]').forEach((input) => input.addEventListener('change', syncDelivery));
    $('#anonymousGift').addEventListener('change', (event) => { $('#giftMessageField').hidden = !event.target.checked; });

    $('#checkoutForm').addEventListener('submit', async (event) => {
      event.preventDefault();
      const errorBox = $('#checkoutError');
      const successBox = $('#checkoutSuccess');
      const button = $('#confirmOrder');
      errorBox.hidden = true; successBox.hidden = true;
      button.disabled = true; button.textContent = 'Confirming…';
      try {
        const { order } = await api('/api/orders', { method: 'POST', body: {
          name: $('#name').value,
          email: $('#email').value,
          phone: $('#phone').value,
          city: $('#city').value,
          address: $('#address').value,
          postalCode: $('#postalCode').value,
          notes: $('#notes').value,
          anonymousGift: $('#anonymousGift').checked,
          giftMessage: $('#giftMessage').value,
          deliveryMethod: document.querySelector('input[name="deliveryMethod"]:checked').value,
          branch: $('#branch').value,
          deliveryCompany: $('#deliveryCompanyName').value,
          paymentMethod: document.querySelector('input[name="paymentMethod"]:checked').value,
        }});
        sessionStorage.setItem('bloomhavenLastOrder', JSON.stringify({ code: order.code, email: order.customer.email }));
        await refresh();
        successBox.innerHTML = `Order <strong>${escapeHtml(order.code)}</strong> confirmed. Redirecting to tracking…`;
        successBox.hidden = false;
        setTimeout(() => { window.location.href = 'track-order.html'; }, 900);
      } catch (error) {
        errorBox.textContent = error.message;
        errorBox.hidden = false;
        errorBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
        button.disabled = false; button.textContent = 'Confirm order';
      }
    });
  });
})();

(() => {
  const { api, money, escapeHtml, toast, addToCart, toggleWishlist, state } = window.BloomHaven;
  let category = 'all';
  let products = [];
  let debounce;

  const grid = document.querySelector('#productGrid');

  function discount(product) {
    if (!product.compareAtPrice || product.compareAtPrice <= product.price) return '';
    return `<span class="discount">-${Math.round((1 - product.price / product.compareAtPrice) * 100)}%</span>`;
  }

  function stockLabel(product) {
    if (product.stock === 0) return '<span class="stock-out">Out of stock</span>';
    if (product.stock <= 5) return `<span class="stock-low">Only ${product.stock} left</span>`;
    return `<span>${product.stock} in stock</span>`;
  }

  function renderProducts() {
    const saved = new Set(state.wishlist.items.map((item) => item.id));
    if (!products.length) {
      grid.innerHTML = '<div class="empty-state"><span class="big">🔍</span><strong>No products found</strong><p>Try another search, category, or price range.</p></div>';
      return;
    }
    grid.innerHTML = products.map((product) => `
      <article class="product-card">
        <div class="product-media">
          <img src="${escapeHtml(product.imageUrl)}" alt="${escapeHtml(product.name)}" loading="lazy">
          ${discount(product)}
          <button class="heart-button ${saved.has(product.id) ? 'saved' : ''}" type="button"
            data-wishlist-product="${product.id}" aria-label="Save ${escapeHtml(product.name)} to wishlist">${saved.has(product.id) ? '♥' : '♡'}</button>
        </div>
        <div class="product-body">
          <div class="product-meta"><span>${escapeHtml(product.category)}</span>${stockLabel(product)}</div>
          <h3>${escapeHtml(product.name)}</h3>
          <p>${escapeHtml(product.description)}</p>
          <div class="price-row"><span class="price">${money(product.price)}</span>
            ${product.compareAtPrice ? `<span class="old-price">${money(product.compareAtPrice)}</span>` : ''}</div>
          <button class="btn full" type="button" data-add-product="${product.id}" ${product.stock ? '' : 'disabled'}>
            ${product.stock ? 'Add to cart' : 'Out of stock'}
          </button>
        </div>
      </article>`).join('');
  }

  async function loadProducts() {
    const params = new URLSearchParams();
    const search = document.querySelector('#searchInput').value.trim();
    const sort = document.querySelector('#sortProducts').value;
    const range = document.querySelector('#priceRange').value;
    if (search) params.set('search', search);
    if (category !== 'all') params.set('category', category);
    params.set('sort', sort);
    if (range !== 'all') {
      const [min, max] = range.split('-');
      if (min) params.set('minPrice', min);
      if (max) params.set('maxPrice', max);
    }
    grid.innerHTML = '<div class="empty-state"><span class="big">🌷</span>Loading fresh flowers…</div>';
    try {
      const data = await api(`/api/products?${params}`);
      products = data.products;
      renderProducts();
    } catch (error) {
      grid.innerHTML = `<div class="empty-state"><span class="big">⚠️</span><strong>Could not load products</strong><p>${escapeHtml(error.message)}</p></div>`;
    }
  }

  async function loadReviews() {
    const container = document.querySelector('#reviewGrid');
    try {
      const { reviews } = await api('/api/reviews');
      container.innerHTML = reviews.slice(0, 6).map((review) => `
        <article class="review-card">
          <div class="stars" aria-label="${review.rating} out of 5 stars">${'★'.repeat(review.rating)}${'☆'.repeat(5 - review.rating)}</div>
          <p>${escapeHtml(review.comment)}</p>
          <div class="review-person"><span class="avatar">${escapeHtml(review.customerName.charAt(0).toUpperCase())}</span>
            <span><strong>${escapeHtml(review.customerName)}</strong><span>Happy customer</span></span></div>
        </article>`).join('') || '<div class="empty-state">No reviews yet.</div>';
    } catch (error) {
      container.innerHTML = `<div class="empty-state">${escapeHtml(error.message)}</div>`;
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    loadProducts();
    loadReviews();

    document.querySelector('#searchInput').addEventListener('input', () => {
      clearTimeout(debounce);
      debounce = setTimeout(loadProducts, 250);
    });
    document.querySelector('#sortProducts').addEventListener('change', loadProducts);
    document.querySelector('#priceRange').addEventListener('change', loadProducts);
    document.querySelector('#categoryRow').addEventListener('click', (event) => {
      const button = event.target.closest('[data-category]');
      if (!button) return;
      category = button.dataset.category;
      document.querySelectorAll('[data-category]').forEach((chip) => chip.classList.toggle('active', chip === button));
      loadProducts();
    });

    grid.addEventListener('click', async (event) => {
      const add = event.target.closest('[data-add-product]');
      const wish = event.target.closest('[data-wishlist-product]');
      try {
        if (add) await addToCart(Number(add.dataset.addProduct));
        if (wish) { await toggleWishlist(Number(wish.dataset.wishlistProduct)); renderProducts(); }
      } catch (error) { toast(error.message); }
    });

    document.querySelector('#contactForm').addEventListener('submit', async (event) => {
      event.preventDefault();
      const success = document.querySelector('#contactSuccess');
      const errorBox = document.querySelector('#contactError');
      success.hidden = true; errorBox.hidden = true;
      try {
        await api('/api/contact', { method: 'POST', body: {
          name: document.querySelector('#contactName').value,
          email: document.querySelector('#contactEmail').value,
          phone: document.querySelector('#contactPhone').value,
          message: document.querySelector('#contactMessage').value,
        }});
        event.target.reset();
        success.hidden = false;
      } catch (error) {
        errorBox.textContent = error.message;
        errorBox.hidden = false;
      }
    });

    document.querySelector('#reviewForm').addEventListener('submit', async (event) => {
      event.preventDefault();
      try {
        await api('/api/reviews', { method: 'POST', body: {
          rating: Number(document.querySelector('#reviewRating').value),
          comment: document.querySelector('#reviewComment').value,
        }});
        event.target.reset();
        await loadReviews();
        toast('Thank you for your review 🌸');
      } catch (error) { toast(error.message); }
    });

    const syncReviewForm = () => {
      document.querySelector('#reviewFormCard').hidden = !state.user;
      renderProducts();
    };
    document.addEventListener('bloomhaven:state', syncReviewForm);
    document.addEventListener('bloomhaven:wishlist-changed', renderProducts);
  });
})();

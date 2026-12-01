// =====================================================
//  WAGALA ESTATE — homepage: live featured houses + land from the database
// =====================================================
(() => {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const houses = $('#homeListings');
  const land = $('#homeLand');
  if (!houses || !land) return;

  const KIND = {
    all: { type: 'property', limit: 6 },
    rent: { type: 'property', limit: 6, category: 'house_rent,studio,villa,duplex' },
    hotel: { type: 'property', limit: 6, category: 'guest_house,hotel' },
  };
  let seq = 0;

  const empty = (title, text, links) => `<div class="lstate"><h3>${title}</h3><p>${text}</p>${links ? `<div class="lstate-actions">${links}</div>` : ''}</div>`;

  async function loadHouses(kind = 'all') {
    const mine = ++seq;
    houses.innerHTML = API.skeletonHTML(6);
    const res = await API.listings.list(KIND[kind]);
    if (mine !== seq) return;
    if (!res.success) {
      houses.innerHTML = empty("We couldn't load the listings", API.esc(res.message), '<button class="btn btn-gold" id="homeRetry" type="button">Try again</button>');
      $('#homeRetry').addEventListener('click', () => loadHouses(kind));
      return;
    }
    const items = res.data.listings;
    houses.innerHTML = items.length
      ? items.map((x) => API.cardHTML(x, 'listings.html')).join('')
      : kind === 'all'
        ? empty('New listings are coming soon', 'Property owners can publish their house in minutes.', '<a class="btn btn-gold" href="register-property.html">List your house</a>')
        : empty('Nothing here yet', 'No listings in this category right now — check back soon or browse everything.', '<a class="btn btn-outline-gold" href="listings.html">Browse all listings</a>');
  }

  async function loadLand() {
    land.innerHTML = API.skeletonHTML(3);
    const res = await API.listings.list({ type: 'land', limit: 3 });
    if (!res.success) { land.innerHTML = empty("We couldn't load the land listings", API.esc(res.message)); return; }
    const items = res.data.listings;
    land.innerHTML = items.length
      ? items.map((x) => API.cardHTML(x, 'listings.html')).join('')
      : empty('No land listed yet', 'Own a plot? List it for free — you only pay when it sells.', '<a class="btn btn-gold" href="land-for-sale.html#list">List your land</a>');
  }

  // existing tab buttons on the homepage call switchTab(button, kind)
  window.switchTab = (btn, kind) => {
    document.querySelectorAll('.listing-tab').forEach((t) => t.classList.toggle('active', t === btn));
    loadHouses(KIND[kind] ? kind : 'all');
  };

  // hero: real number of live listings
  API.listings.list({ type: 'all', limit: 1 }).then((r) => {
    const el = $('#liveCount');
    if (el) el.textContent = r.success ? API.fmt(r.data.pagination.total) : '—';
  });

  // hero search bar -> listings page with the chosen filters
  const btn = $('#heroSearchBtn');
  if (btn) {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      const box = document.querySelector('.search-bar-inner');
      const [where, type, price] = [...box.querySelectorAll('input.search-input, select.search-input')];
      const p = new URLSearchParams();
      if (where.value.trim()) p.set('q', where.value.trim());
      const cat = { 'House for Rent': 'house_rent', 'Guest House / Hotel': 'guest_house,hotel', 'Villa': 'villa', 'Studio / Apartment': 'studio' }[type.value];
      if (cat) { p.set('type', 'property'); p.set('category', cat); }
      const max = { 'Under 50,000 FCFA/mo': 50000, '50k – 150k FCFA/mo': 150000, '150k – 300k FCFA/mo': 300000 }[price.value];
      if (max) { p.set('type', 'property'); p.set('max_price', max); }
      location.href = 'listings.html' + (p.toString() ? `?${p}` : '');
    });
  }

  loadHouses('all');
  loadLand();
})();

// =====================================================
//  WAGALA ESTATE — listings page
//  Shows every house and plot of land stored in the database, live.
// =====================================================
(() => {
  'use strict';
  const { esc, fmt, assetUrl, CATEGORY, LAND_USE, PERIOD, VIEW_LABEL } = API;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];

  const SLIDER = { property: { max: 500000, step: 10000 }, land: { max: 100000000, step: 1000000 } };
  const PRICE_SORTS = [['newest', 'Featured & newest'], ['price_asc', 'Price: low to high'], ['price_desc', 'Price: high to low'], ['views', 'Most viewed']];
  const SORTS = { all: [['newest', 'Newest first'], ['views', 'Most viewed']], property: PRICE_SORTS, land: PRICE_SORTS };
  const NEGOTIABLE = { yes: 'Negotiable', slightly: 'Slightly negotiable', no: 'Fixed price' };

  const state = {
    type: 'all', q: '', hoods: new Set(), cats: new Set(), uses: new Set(), amenities: new Set(),
    eco: false, beds: '', minArea: '', maxPrice: 0, sort: 'newest', page: 1,
  };
  const grid = $('#listingsGrid');
  let seq = 0;   // list requests
  let dseq = 0;  // detail-popup requests (separate, so they never cancel each other)

  // ───────────── build the request from the current filters ─────────────
  function params() {
    const p = { type: state.type, page: state.page, limit: 12, sort: state.sort };
    if (state.q) p.q = state.q;
    if (state.hoods.size) p.neighbourhood = [...state.hoods].join(',');
    if (state.type === 'property') {
      if (state.cats.size) p.category = [...state.cats].join(',');
      if (state.maxPrice) p.max_price = state.maxPrice;
      if (state.beds !== '') p.bedrooms = state.beds;
      if (state.amenities.size) p.amenities = [...state.amenities].join(',');
      if (state.eco) p.eco = '1';
    }
    if (state.type === 'land') {
      if (state.uses.size) p.land_use = [...state.uses].join(',');
      if (state.maxPrice) p.max_price = state.maxPrice;
      if (state.minArea) p.min_area = state.minArea;
    }
    return p;
  }
  const hasFilters = () => !!(state.q || state.hoods.size || state.cats.size || state.uses.size || state.amenities.size || state.eco || state.beds !== '' || state.minArea || state.maxPrice);

  // ───────────── load + draw ─────────────
  async function load() {
    const mine = ++seq;
    grid.innerHTML = API.skeletonHTML(6);
    $('#pagination').innerHTML = '';
    $('#resultCount').textContent = 'Loading…';
    const res = await API.listings.list(params());
    if (mine !== seq) return; // a newer request replaced this one
    if (!res.success) return showError(res);
    const { listings, pagination } = res.data;
    $('#resultCount').innerHTML = `<strong>${fmt(pagination.total)}</strong> ${pagination.total === 1 ? 'listing' : 'listings'} found`;
    if (!listings.length) return showEmpty();
    grid.innerHTML = listings.map((x) => API.cardHTML(x)).join('');
    drawPagination(pagination);
  }

  function showError(res) {
    $('#resultCount').textContent = '';
    grid.innerHTML = `<div class="lstate"><h3>We couldn't load the listings</h3>
      <p>${esc(res.message || 'Something went wrong.')}</p>
      <div class="lstate-actions"><button class="btn btn-gold" id="retryBtn" type="button">Try again</button></div></div>`;
    $('#retryBtn').addEventListener('click', load);
  }

  function showEmpty() {
    if (hasFilters()) {
      grid.innerHTML = `<div class="lstate"><h3>No listings match your filters</h3><p>Try removing a filter or searching for something broader.</p>
        <div class="lstate-actions"><button class="btn btn-outline-gold" id="clearInEmpty" type="button">Clear all filters</button></div></div>`;
      $('#clearInEmpty').addEventListener('click', clearAll);
    } else {
      const what = state.type === 'land' ? 'land' : state.type === 'property' ? 'houses' : 'houses or land';
      grid.innerHTML = `<div class="lstate"><h3>No ${what} listed yet</h3><p>New listings appear here the moment an owner publishes them.</p>
        <div class="lstate-actions"><a class="btn btn-gold" href="register-property.html">List your house</a><a class="btn btn-outline-gold" href="land-for-sale.html#list">List your land</a></div></div>`;
    }
  }

  function drawPagination({ page, pages }) {
    if (pages <= 1) { $('#pagination').innerHTML = ''; return; }
    const nums = [];
    for (let i = 1; i <= pages; i++) if (i === 1 || i === pages || Math.abs(i - page) <= 1) nums.push(i);
    let html = `<button class="page-btn" data-page="${page - 1}" ${page === 1 ? 'disabled' : ''} aria-label="Previous page">‹</button>`;
    let last = 0;
    for (const n of nums) {
      if (n - last > 1) html += '<span class="page-btn" style="border:none;cursor:default">…</span>';
      html += `<button class="page-btn ${n === page ? 'active' : ''}" data-page="${n}" ${n === page ? 'aria-current="page"' : ''}>${n}</button>`;
      last = n;
    }
    html += `<button class="page-btn" data-page="${page + 1}" ${page === pages ? 'disabled' : ''} aria-label="Next page">›</button>`;
    $('#pagination').innerHTML = html;
  }

  // ───────────── sidebar controls ─────────────
  function updatePriceLabel() {
    const r = $('#priceRange');
    $('#priceVal').textContent = +r.value >= +r.max ? 'Any price' : `Up to ${fmt(r.value)} FCFA`;
  }

  function syncControls() {
    $$('.filter-chip[data-group]').forEach((c) => {
      const g = c.dataset.group, v = c.dataset.value;
      const on = g === 'eco' ? state.eco : (state[g] instanceof Set ? state[g].has(v) : state[g] === v);
      c.classList.toggle('active', on);
      c.setAttribute('aria-pressed', on);
    });
    $$('input[type=checkbox][data-group]').forEach((c) => { c.checked = state[c.dataset.group].has(c.value); });
    $('#searchInput').value = state.q;
  }

  function applyTypeUI() {
    $$('[data-for]').forEach((el) => { el.hidden = !el.dataset.for.split(' ').includes(state.type); });
    $$('.type-tab').forEach((b) => { const on = b.dataset.type === state.type; b.classList.toggle('active', on); b.setAttribute('aria-selected', on); });
    const sel = $('#sortSelect');
    sel.innerHTML = SORTS[state.type].map(([v, l]) => `<option value="${v}">${l}</option>`).join('');
    if (!SORTS[state.type].some(([v]) => v === state.sort)) state.sort = 'newest';
    sel.value = state.sort;
    const s = SLIDER[state.type];
    if (s) { const r = $('#priceRange'); r.max = s.max; r.step = s.step; r.value = state.maxPrice || s.max; updatePriceLabel(); }
    syncControls();
  }

  function setType(t) {
    state.type = t;
    state.cats.clear(); state.uses.clear(); state.amenities.clear();
    state.eco = false; state.beds = ''; state.minArea = ''; state.maxPrice = 0; state.page = 1;
    applyTypeUI();
    load();
  }

  function clearAll() {
    state.q = ''; state.hoods.clear(); state.cats.clear(); state.uses.clear(); state.amenities.clear();
    state.eco = false; state.beds = ''; state.minArea = ''; state.maxPrice = 0; state.page = 1;
    applyTypeUI();
    load();
  }

  const changed = () => { state.page = 1; load(); };
  const toggle = (set, v) => (set.has(v) ? set.delete(v) : set.add(v));

  $('#typeTabs').addEventListener('click', (e) => { const b = e.target.closest('.type-tab'); if (b && b.dataset.type !== state.type) setType(b.dataset.type); });

  $('#filterSidebar').addEventListener('click', (e) => {
    const chip = e.target.closest('.filter-chip[data-group]');
    if (!chip) return;
    const g = chip.dataset.group, v = chip.dataset.value;
    if (g === 'cats' || g === 'uses') toggle(state[g], v);
    else if (g === 'beds' || g === 'minArea') state[g] = state[g] === v ? '' : v;
    else if (g === 'eco') state.eco = !state.eco;
    syncControls();
    changed();
  });
  $('#filterSidebar').addEventListener('change', (e) => {
    const cb = e.target.closest('input[type=checkbox][data-group]');
    if (cb) { toggle(state[cb.dataset.group], cb.value); changed(); }
  });
  $('#priceRange').addEventListener('input', updatePriceLabel);
  $('#priceRange').addEventListener('change', (e) => { state.maxPrice = +e.target.value >= +e.target.max ? 0 : +e.target.value; changed(); });
  let searchTimer;
  $('#searchInput').addEventListener('input', (e) => { clearTimeout(searchTimer); searchTimer = setTimeout(() => { state.q = e.target.value.trim(); changed(); }, 350); });
  $('#clearFilters').addEventListener('click', clearAll);
  $('#sortSelect').addEventListener('change', (e) => { state.sort = e.target.value; changed(); });
  $('#filterToggle').addEventListener('click', () => $('#filterSidebar').classList.toggle('open'));
  $$('.view-btn').forEach((b) => b.addEventListener('click', () => {
    $$('.view-btn').forEach((x) => x.classList.toggle('active', x === b));
    grid.classList.toggle('list-view', b.dataset.view === 'list');
  }));
  $('#pagination').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-page]');
    if (!b || b.disabled) return;
    state.page = +b.dataset.page;
    load();
    $('.listings-topbar').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  // ───────────── detail pop-up ─────────────
  const overlay = $('#detailModal');
  const box = $('#detailBox');
  let lastFocus = null;
  let galleryStep = null;

  const labelFor = (l) => VIEW_LABEL[l] || l || '';

  function detailHTML(d) {
    const land = d.type === 'land';
    const kind = land ? `${LAND_USE[d.land_use] || ''} land`.trim() : (CATEGORY[d.category] || 'Property');
    const facts = land
      ? [['Land area', `${fmt(d.area_sqm)} m²`], ['Use', LAND_USE[d.land_use] || '—'], ['Documents', d.document_type || 'Ask our team'], ['Price', NEGOTIABLE[d.negotiable] || '—']]
      : [['Type', CATEGORY[d.category] || '—'], [d.category === 'hotel' || d.category === 'guest_house' ? 'Rooms' : 'Bedrooms', d.bedrooms === null ? '—' : d.bedrooms === 0 ? 'Studio' : d.bedrooms],
         ['Bathrooms', d.bathrooms ?? '—'], ['Area', d.area_sqm ? `${fmt(d.area_sqm)} m²` : '—']];
    const imgs = d.images.length ? d.images : [{ url: null, label: '' }];
    return `
      <button class="lm-close" id="dmClose" type="button" aria-label="Close">✕</button>
      <div class="lm-gallery">
        <div class="lm-main">
          <img id="dmMain" src="${esc(assetUrl(imgs[0].url))}" alt="${esc(d.title)}" onerror="this.onerror=null;this.src='${API.PLACEHOLDER}'">
          <span class="lm-viewlabel" id="dmLabel"></span>
          ${imgs.length > 1 ? '<button class="lm-nav prev" type="button" aria-label="Previous photo">‹</button><button class="lm-nav next" type="button" aria-label="Next photo">›</button>' : ''}
        </div>
        ${imgs.length > 1 ? `<div class="lm-thumbs">${imgs.map((im, i) => `<button class="lm-thumb ${i === 0 ? 'active' : ''}" type="button" aria-label="Photo ${i + 1}"><img src="${esc(assetUrl(im.url))}" alt="" loading="lazy"></button>`).join('')}</div>` : ''}
      </div>
      <div class="lm-info">
        <div class="lm-badges">${d.is_featured ? '<span class="badge badge-gold">Featured</span>' : ''}<span class="badge ${land ? 'badge-green' : 'badge-blue'}">${esc(kind)}</span>${d.is_eco ? '<span class="badge badge-green">🌿 Eco-friendly</span>' : ''}</div>
        <div class="lm-price">${fmt(d.price)}<small>FCFA ${land ? '' : esc(PERIOD[d.price_period] || '')}</small></div>
        <h2 class="lm-title" id="dmTitle">${esc(d.title)}</h2>
        <p class="lm-loc">📍 ${esc(d.neighbourhood)}, ${esc(d.city || 'Yaoundé')}</p>
        <div class="lm-facts">${facts.map(([k, v]) => `<div class="lm-fact"><span>${esc(k)}</span><strong>${esc(v)}</strong></div>`).join('')}</div>
        <p class="lm-desc">${esc(d.description).replace(/\n/g, '<br>')}</p>
        ${!land && d.amenities?.length ? `<div class="lm-amenities">${d.amenities.map((a) => `<span>${esc(a)}</span>`).join('')}</div>` : ''}
        <div class="lm-note">🔒 <strong>Wagalla Estate handles everything for you.</strong> The owner's details are kept private — we arrange the ${land ? 'site visit' : 'viewing'} and the paperwork.
          ${!land && d.visiting_fee ? `<br>An accompanied viewing has a visiting fee of <strong>${fmt(d.visiting_fee)} FCFA</strong>.` : ''}</div>
        <form class="lm-form" id="enqForm" novalidate>
          <h4>${land ? 'Enquire about this plot' : 'Request a viewing'}</h4>
          <div class="form-group"><label for="enqName">Your name</label><input id="enqName" maxlength="120" autocomplete="name" required></div>
          <div class="form-group"><label for="enqPhone">Phone / WhatsApp</label><input id="enqPhone" type="tel" maxlength="30" autocomplete="tel" placeholder="+(237) 6XX XXX XXX" required></div>
          <div class="form-group"><label for="enqText">Message</label><textarea id="enqText" rows="3" maxlength="2000" required></textarea></div>
          <button class="btn btn-gold" style="width:100%" type="submit" id="enqBtn">Send to Wagalla Estate →</button>
          <div class="lm-msg" id="enqMsg" role="status"></div>
          <p style="font-size:.78rem;color:var(--muted);margin-top:.9rem;text-align:center">Prefer to talk? Call <a href="tel:+237650142377" style="color:var(--gold)">+(237) 650-142-377</a></p>
        </form>
      </div>`;
  }

  function setupGallery(images) {
    if (images.length < 2) { const l = $('#dmLabel'); l.textContent = labelFor(images[0]?.label); l.hidden = !l.textContent; return; }
    let i = 0;
    const main = $('#dmMain'), label = $('#dmLabel'), thumbs = $$('.lm-thumb');
    const show = (n) => {
      i = (n + images.length) % images.length;
      main.src = assetUrl(images[i].url);
      label.textContent = labelFor(images[i].label); label.hidden = !label.textContent;
      thumbs.forEach((t, k) => t.classList.toggle('active', k === i));
      thumbs[i]?.scrollIntoView({ block: 'nearest', inline: 'center' });
    };
    thumbs.forEach((t, k) => t.addEventListener('click', () => show(k)));
    $('.lm-nav.prev').addEventListener('click', () => show(i - 1));
    $('.lm-nav.next').addEventListener('click', () => show(i + 1));
    galleryStep = (d) => show(i + d);
    show(0);
  }

  function wireEnquiry(d) {
    const me = API.auth.getUser();
    $('#enqName').value = me ? `${me.first_name} ${me.last_name}` : '';
    $('#enqPhone').value = me?.phone || '';
    $('#enqText').value = d.type === 'land'
      ? `Hello Wagalla Estate, I am interested in "${d.title}" (${fmt(d.area_sqm)} m², ${d.neighbourhood}). Please contact me.`
      : `Hello Wagalla Estate, I would like to arrange a viewing of "${d.title}" in ${d.neighbourhood}. Please contact me.`;
    $('#enqForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const msg = $('#enqMsg'), btn = $('#enqBtn');
      const name = $('#enqName').value.trim(), phone = $('#enqPhone').value.trim(), text = $('#enqText').value.trim();
      msg.className = 'lm-msg';
      if (!name || phone.length < 8 || !text) { msg.className = 'lm-msg err'; msg.textContent = 'Please enter your name, a phone number we can reach you on, and a short message.'; return; }
      btn.disabled = true; btn.textContent = 'Sending…';
      const res = await API.enquiries.create({ type: d.type, listing_id: d.id, sender_name: name, sender_phone: phone, message: text });
      if (res.success) {
        msg.className = 'lm-msg ok'; msg.textContent = res.message;
        btn.textContent = '✓ Sent';
        $$('#enqForm input, #enqForm textarea').forEach((x) => (x.disabled = true));
      } else {
        msg.className = 'lm-msg err'; msg.textContent = res.message || 'Could not send your message. Please try again.';
        btn.disabled = false; btn.textContent = 'Send to Wagalla Estate →';
      }
    });
  }

  async function openDetail(type, id) {
    if (!overlay.classList.contains('open')) lastFocus = document.activeElement;
    overlay.classList.add('open'); overlay.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
    box.innerHTML = '<button class="lm-close" id="dmClose" type="button" aria-label="Close">✕</button><div class="lm-loading">Loading…</div>';
    $('#dmClose').focus();
    const mine = ++dseq;
    const res = await API.listings.get(type, id);
    if (mine !== dseq || !overlay.classList.contains('open')) return;
    if (!res.success) {
      box.innerHTML = `<button class="lm-close" id="dmClose" type="button" aria-label="Close">✕</button>
        <div class="lm-loading"><h3 style="color:var(--ivory);font-size:1.4rem;margin-bottom:.5rem">${res.status === 404 ? 'This listing is no longer available' : "We couldn't load this listing"}</h3>
        <p>${res.status === 404 ? 'It may have been rented, sold or taken down.' : esc(res.message)}</p></div>`;
      return;
    }
    galleryStep = null;
    box.innerHTML = detailHTML(res.data);
    setupGallery(res.data.images);
    wireEnquiry(res.data);
    $('#dmClose').focus();
  }

  function closeDetail(fromRoute = false) {
    if (!overlay.classList.contains('open')) return;
    overlay.classList.remove('open'); overlay.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
    galleryStep = null;
    if (!fromRoute && location.hash) history.replaceState(null, '', location.pathname + location.search);
    lastFocus?.focus?.();
  }

  overlay.addEventListener('click', (e) => { if (e.target === overlay || e.target.closest('#dmClose')) closeDetail(); });
  document.addEventListener('keydown', (e) => {
    if (!overlay.classList.contains('open')) return;
    if (e.key === 'Escape') closeDetail();
    else if (e.key === 'ArrowLeft' && galleryStep && !/INPUT|TEXTAREA/.test(e.target.tagName)) galleryStep(-1);
    else if (e.key === 'ArrowRight' && galleryStep && !/INPUT|TEXTAREA/.test(e.target.tagName)) galleryStep(1);
  });

  // #property:<id> / #land:<id> opens a listing (this is how cards and shared links work)
  function route() {
    const m = /^#(property|land):([0-9a-f-]{36})$/i.exec(location.hash);
    if (m) openDetail(m[1].toLowerCase(), m[2].toLowerCase()); else closeDetail(true);
  }
  window.addEventListener('hashchange', route);

  // ───────────── start ─────────────
  const url = new URLSearchParams(location.search);
  if (['property', 'land'].includes(url.get('type'))) state.type = url.get('type');
  if (url.get('q')) state.q = url.get('q').slice(0, 80);
  if (state.type === 'property') {
    (url.get('category') || '').split(',').forEach((c) => c.trim() && state.cats.add(c.trim()));
    if (+url.get('max_price') > 0) state.maxPrice = +url.get('max_price');
  }
  if (url.get('neighbourhood')) url.get('neighbourhood').split(',').forEach((h) => h.trim() && state.hoods.add(h.trim()));
  applyTypeUI();
  load();
  route();
})();

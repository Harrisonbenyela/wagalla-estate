// =====================================================
//  WAGALA ESTATE — land for sale page
//  * shows plots stored in the database
//  * owner agreement pop-up  ->  "list your land" form  ->  saved to the database
// =====================================================
(() => {
  'use strict';
  const { esc, fmt } = API;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];

  function field(root, labelStart) {
    for (const g of root.querySelectorAll('.form-group')) {
      const l = g.querySelector('label');
      if (l && l.textContent.trim().toLowerCase().startsWith(labelStart.toLowerCase())) return g.querySelector('input,select,textarea');
    }
    return null;
  }

  // ───────────── browse plots ─────────────
  const grid = $('#landGrid');
  const pager = $('#landPagination');
  const view = { hood: '', page: 1 };
  let seq = 0;

  async function loadLand() {
    const mine = ++seq;
    grid.innerHTML = API.skeletonHTML(6);
    pager.innerHTML = '';
    const res = await API.listings.list({ type: 'land', neighbourhood: view.hood, page: view.page, limit: 9 });
    if (mine !== seq) return;
    if (!res.success) {
      grid.innerHTML = `<div class="lstate"><h3>We couldn't load the land listings</h3><p>${esc(res.message)}</p><div class="lstate-actions"><button class="btn btn-gold" id="landRetry" type="button">Try again</button></div></div>`;
      $('#landRetry').addEventListener('click', loadLand);
      return;
    }
    const { listings, pagination } = res.data;
    grid.innerHTML = listings.length
      ? listings.map((x) => API.cardHTML(x, 'listings.html')).join('')
      : `<div class="lstate"><h3>${view.hood ? `No land listed in ${esc(view.hood)} yet` : 'No land listed yet'}</h3><p>Own a plot? Be the first — it is free to list and you only pay when it sells.</p>
         <div class="lstate-actions"><button class="btn btn-gold" type="button" onclick="openAgreement()">List your land</button></div></div>`;
    if (pagination.pages > 1) {
      pager.innerHTML = Array.from({ length: pagination.pages }, (_, i) => i + 1)
        .map((n) => `<button class="page-btn ${n === pagination.page ? 'active' : ''}" data-page="${n}">${n}</button>`).join('');
    }
  }
  pager.addEventListener('click', (e) => { const b = e.target.closest('[data-page]'); if (b) { view.page = +b.dataset.page; loadLand(); grid.scrollIntoView({ behavior: 'smooth', block: 'start' }); } });
  window.filterLand = (btn, hood) => {
    $$('.filter-chip').forEach((c) => c.classList.toggle('active', c === btn));
    view.hood = hood === 'all' ? '' : hood;
    view.page = 1;
    loadLand();
  };

  // ───────────── owner agreement pop-up ─────────────
  window.openAgreement = () => {
    $('#agreementModal').classList.add('open');
    ['check1', 'check2', 'check3', 'check4'].forEach((id) => (document.getElementById(id).checked = false));
    window.checkAllAgreement();
  };
  window.closeAgreement = () => $('#agreementModal').classList.remove('open');
  window.checkAllAgreement = () => {
    const all = ['check1', 'check2', 'check3', 'check4'].every((id) => document.getElementById(id).checked);
    const btn = $('#acceptAgreementBtn');
    btn.disabled = !all;
    btn.style.opacity = all ? '1' : '0.4';
    btn.style.pointerEvents = all ? 'auto' : 'none';
  };
  window.acceptAgreement = () => {
    window.closeAgreement();
    $('#uploadSection').classList.add('active');
    prepareForm();
    setTimeout(() => $('#uploadSection').scrollIntoView({ behavior: 'smooth', block: 'start' }), 150);
  };
  $('#agreementModal').addEventListener('click', (e) => { if (e.target === e.currentTarget) window.closeAgreement(); });

  // ───────────── the "list your land" form ─────────────
  const form = $('#uploadForm');
  const signedInOwner = () => { const u = API.auth.getUser(); return API.auth.isLoggedIn() && u && ['owner', 'admin'].includes(u.role) ? u : null; };
  let prepared = false;

  function prepareForm() {
    if (prepared) return;
    prepared = true;
    field(form, 'National ID')?.closest('.form-group')?.remove(); // not stored, so we don't ask for it
    const u = signedInOwner();
    if (u) {
      // already has an owner account: hide the account section
      const title = form.querySelector('.upload-step-title');
      let el = title.nextElementSibling;
      while (el && !el.classList.contains('upload-step-title')) { const next = el.nextElementSibling; el.style.display = 'none'; el = next; }
      title.innerHTML = `1. Signed in as <span style="color:var(--ivory)">${esc(u.first_name)} ${esc(u.last_name)}</span>`;
    }
  }

  function showError(html) {
    $('#landError')?.remove();
    const el = document.createElement('div');
    el.id = 'landError';
    el.setAttribute('role', 'alert');
    el.style.cssText = 'background:rgba(90,30,30,.4);border:1px solid rgba(232,123,123,.35);border-radius:3px;padding:12px 16px;font-size:.86rem;color:#E87B7B;margin:1rem 0;line-height:1.6;';
    el.innerHTML = html;
    $('#landSubmitBtn').before(el);
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  // photos: each box holds one compressed photo; the "Document" photo is kept PRIVATE (admins only)
  const boxes = $$('.photo-box');
  const photos = new Map();
  window.previewPhoto = async (input) => {
    const box = input.closest('.photo-box');
    const file = input.files[0];
    if (!file) return;
    $('#landError')?.remove();
    try {
      const data = await API.compressImage(file);
      photos.set(box, data);
      box.querySelector('.photo-preview').style.backgroundImage = `url(${data})`;
      box.classList.add('uploaded');
      box.querySelector('.ph-icon').textContent = '✓';
    } catch (err) {
      photos.delete(box);
      input.value = '';
      showError(esc(err.message));
    }
  };

  window.calcLandComm = () => {
    const price = parseFloat($('#landPriceInput').value) || 0;
    $('#lcAskingPrice').textContent = price > 0 ? `${fmt(price)} FCFA` : '—';
    $('#lcCommission').textContent = price > 0 ? `${fmt(Math.round(price * 0.1))} FCFA` : '—';
    $('#lcYouReceive').textContent = price > 0 ? `${fmt(price - Math.round(price * 0.1))} FCFA` : '—';
  };

  window.submitLandListing = async () => {
    $('#landError')?.remove();
    const f = (l) => field(form, l);
    const btn = $('#landSubmitBtn');

    const title = f('Plot').value.trim();
    const description = f('Description').value.trim();
    const hood = f('Neighbourhood').value;
    const area = Number(f('Land Area').value);
    const price = Number(f('Your Asking Price').value);
    if (title.length < 5) return showError('Please give your plot a title (at least 5 characters).');
    if (description.length < 20) return showError('Please describe your land in a few sentences (at least 20 characters).');
    if (!hood || /select/i.test(hood)) return showError('Please choose the neighbourhood.');
    if (!(area > 0)) return showError('Please enter the land area in m².');
    if (!(price >= 10000)) return showError('Please enter your asking price in FCFA.');

    const images = boxes.filter((b) => photos.has(b)).map((b) => {
      const label = b.querySelector('.ph-label').textContent.trim();
      return { data: photos.get(b), label, private: /document/i.test(label) };
    });
    if (!images.some((i) => !i.private)) return showError('Please add at least one photo of the land itself (the document photo is private and does not count).');

    btn.disabled = true; btn.textContent = 'Saving…';
    try {
      // 1) account (skipped when already signed in as an owner)
      if (!signedInOwner()) {
        const v = (l) => f(l)?.value.trim() || '';
        const acct = { first_name: v('First Name'), last_name: v('Last Name'), email: v('Email'), phone: v('Phone'), whatsapp: v('WhatsApp'), password: f('Password').value };
        if (!acct.first_name || !acct.last_name || !acct.email || !acct.phone || !acct.password) return showError('Please fill in your account details at the top of the form (name, phone, email and a password).');
        if (acct.password.length < 8) return showError('Your password must be at least 8 characters.');
        const reg = await API.auth.register({ ...acct, role: 'owner', agreed_terms: true });
        if (!reg.success) return showError(esc(reg.message) + (reg.status === 409 ? ' <a href="login.html" style="color:#fff;text-decoration:underline">Go to login</a>' : ''));
        API.updateNav();
      }
      // 2) the land itself
      const res = await API.lands.create({
        title, description, asking_price: price, area_sqm: area,
        negotiable: f('Price Negotiable').value,
        land_use: /mixed/i.test(f('Land Use').value) ? 'mixed' : f('Land Use').value.toLowerCase(),
        neighbourhood: hood, street: f('Precise Location').value.trim(),
        document_type: f('Document Type').value, document_notes: f('Additional Notes').value.trim(), images,
      });
      if (!res.success) return showError(esc(res.message || 'Could not save your listing. Please try again.'));

      const live = res.data.status === 'active';
      form.style.display = 'none';
      const done = $('#uploadSuccess');
      done.innerHTML = `<div style="font-size:4rem;margin-bottom:1rem;">🎉</div>
        <h2 style="font-family:var(--font-display);font-size:2rem;color:var(--gold);margin-bottom:.5rem;">${live ? 'Your land is listed!' : 'Listing submitted!'}</h2>
        <p style="color:var(--muted);max-width:440px;margin:0 auto 1.5rem;line-height:1.7;">${esc(res.message)} Buyers contact Wagalla Estate, never you directly — we reach out when someone is serious.</p>
        <div style="display:flex;justify-content:center;gap:1rem;flex-wrap:wrap;">
          ${live ? `<a href="listings.html#land:${esc(res.data.id)}" class="btn btn-gold">See my listing</a>` : ''}
          <a href="listings.html?type=land" class="btn btn-outline-gold">Browse all land</a>
        </div>`;
      done.classList.add('show');
      done.scrollIntoView({ behavior: 'smooth', block: 'center' });
      loadLand();
    } finally {
      btn.disabled = false; btn.textContent = '✓ Publish my land';
    }
  };

  // ───────────── start ─────────────
  loadLand();
  if (location.hash === '#list') window.openAgreement();
})();

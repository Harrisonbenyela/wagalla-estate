// =====================================================
//  WAGALA ESTATE — owner "list a house" form
//  Step 1 creates the owner account, steps 2-3 collect details + photos,
//  step 4 publishes the property to the database.
// =====================================================
(() => {
  'use strict';
  const { esc, fmt } = API;
  const $ = (s, r = document) => r.querySelector(s);
  const step = (n) => document.getElementById('regStep' + n);

  // Find a form control by the text of its label (so the HTML doesn't need ids everywhere)
  function field(root, labelStart) {
    for (const g of root.querySelectorAll('.form-group')) {
      const l = g.querySelector('label');
      if (l && l.textContent.trim().toLowerCase().startsWith(labelStart.toLowerCase())) return g.querySelector('input,select,textarea');
    }
    return null;
  }

  const CATEGORY = (t) => {
    t = String(t).toLowerCase();
    return t.includes('guest') ? 'guest_house' : t.includes('hotel') ? 'hotel' : t.includes('studio') ? 'studio'
      : t.includes('villa') ? 'villa' : t.includes('duplex') ? 'duplex' : 'house_rent';
  };
  const PHOTOS = [['front', 'front'], ['back', 'back'], ['top', 'top'], ['living', 'living_room'], ['bedroom', 'bedroom'], ['kitchen', 'kitchen']];
  const photos = {}; // input id -> compressed data URL

  // ───────────── messages ─────────────
  function clearError() { document.getElementById('regError')?.remove(); }
  function showError(html) {
    clearError();
    const card = [1, 2, 3, 4].map(step).find((s) => s && s.style.display !== 'none')?.querySelector('.reg-form-card') || document.querySelector('.reg-form-card');
    const el = document.createElement('div');
    el.id = 'regError';
    el.setAttribute('role', 'alert');
    el.style.cssText = 'background:rgba(90,30,30,.4);border:1px solid rgba(232,123,123,.35);border-radius:3px;padding:12px 16px;font-size:.86rem;color:#E87B7B;margin-bottom:1.2rem;line-height:1.6;';
    el.innerHTML = html;
    card.prepend(el);
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  // ───────────── agreement pop-up ─────────────
  window.checkHouseAgreement = () => {
    const all = ['hc1', 'hc2', 'hc3', 'hc4'].every((id) => document.getElementById(id).checked);
    const btn = document.getElementById('houseAcceptBtn');
    btn.disabled = !all;
    btn.style.opacity = all ? '1' : '0.4';
    btn.style.pointerEvents = all ? 'auto' : 'none';
  };

  const signedInOwner = () => { const u = API.auth.getUser(); return API.auth.isLoggedIn() && u && ['owner', 'admin'].includes(u.role) ? u : null; };

  window.acceptHouseAgreement = () => {
    document.getElementById('houseAgreementModal').style.display = 'none';
    document.getElementById('stepIndicator').style.display = 'flex';
    const u = signedInOwner();
    if (u) {
      // already has an owner account -> skip straight to the property details
      step(2).style.display = 'block';
      document.getElementById('dot2').classList.add('active');
      const note = document.createElement('p');
      note.style.cssText = 'font-size:.84rem;color:var(--muted);margin-bottom:1rem;';
      note.innerHTML = `Signed in as <strong style="color:var(--gold)">${esc(u.first_name)} ${esc(u.last_name)}</strong>.`;
      step(2).querySelector('.reg-form-card').prepend(note);
    } else {
      step(1).style.display = 'block';
      if (API.auth.isLoggedIn()) showError('You are logged in with a renter account. To list a property, please <a href="#" id="logoutHere" style="color:#fff;text-decoration:underline">log out</a> and create an owner account.');
      $('#logoutHere')?.addEventListener('click', (e) => { e.preventDefault(); API.auth.logout(); });
    }
  };

  // Step 1 only collects what the server stores (no ID number is stored)
  ['ID Type', 'ID Number'].forEach((l) => field(step(1), l)?.closest('.form-group')?.remove());

  // ───────────── steps ─────────────
  async function createAccount() {
    if (signedInOwner()) return true;
    const s1 = step(1);
    const v = (l) => field(s1, l)?.value.trim() || '';
    const data = { first_name: v('First Name'), last_name: v('Last Name'), email: v('Email'), phone: v('Phone'), whatsapp: v('WhatsApp'), password: field(s1, 'Password').value };
    if (!data.first_name || !data.last_name || !data.email || !data.phone || !data.password) { showError('Please fill in your name, email, phone number and a password.'); return false; }
    if (data.password.length < 8) { showError('Your password must be at least 8 characters.'); return false; }
    if (data.password !== field(s1, 'Confirm Password').value) { showError('The two passwords do not match.'); return false; }
    const res = await API.auth.register({ ...data, role: 'owner', agreed_terms: true });
    if (!res.success) {
      showError(esc(res.message || 'Could not create your account.') + (res.status === 409 ? ' <a href="login.html" style="color:#fff;text-decoration:underline">Go to login</a>' : ''));
      return false;
    }
    API.showNotification(`Welcome, ${res.data.user.first_name}! Your owner account is ready.`);
    API.updateNav();
    return true;
  }

  function validateDetails() {
    const s2 = step(2);
    const title = field(s2, 'Property Title').value.trim();
    const desc = field(s2, 'Description').value.trim();
    const price = Number(field(s2, 'Price').value);
    if (title.length < 5) { showError('Please give your property a title (at least 5 characters).'); return false; }
    if (desc.length < 20) { showError('Please describe your property in a few sentences (at least 20 characters).'); return false; }
    if (!(price >= 500)) { showError('Please enter the price in FCFA.'); return false; }
    return true;
  }

  window.nextRegStep = async (n) => {
    clearError();
    const btn = step(n).querySelector('.btn-gold');
    btn.disabled = true;
    try {
      if (n === 1 && !(await createAccount())) return;
      if (n === 2 && !validateDetails()) return;
      if (n === 3 && !Object.keys(photos).length) { showError('Please add at least one photo — listings with photos get far more visits.'); return; }
      step(n).style.display = 'none';
      step(n + 1).style.display = 'block';
      document.getElementById('dot' + (n + 1)).classList.add('active');
      if (n + 1 === 4) fillReview();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally { btn.disabled = false; }
  };

  window.prevRegStep = (n) => {
    clearError();
    const back = n - 1 === 1 && signedInOwner() ? 2 : n - 1;
    step(n).style.display = 'none';
    step(back).style.display = 'block';
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  function fillReview() {
    const s2 = step(2);
    const price = Number(field(s2, 'Price').value) || 0;
    const per = field(s2, 'Per').value.toLowerCase();
    $('#revPrice').textContent = `${fmt(price)} FCFA / ${per}`;
    $('#revCommission').textContent = per === 'month' ? `${fmt(price)} FCFA` : per === 'year' ? `${fmt(Math.round(price / 12))} FCFA` : 'Agreed with our team';
  }

  // ───────────── photos ─────────────
  window.triggerUpload = (id) => document.getElementById(id).click();
  window.previewUpload = async (input, id) => {
    const file = input.files[0];
    if (!file) return;
    clearError();
    const box = input.closest('.img-upload-box');
    box.querySelector('.upload-sub').textContent = 'Preparing photo…';
    try {
      const dataUrl = await API.compressImage(file);
      photos[id] = dataUrl;
      box.style.backgroundImage = `url(${dataUrl})`;
      box.style.backgroundSize = 'cover';
      box.style.backgroundPosition = 'center';
      box.querySelector('.upload-icon').textContent = '✓';
      box.querySelector('.upload-label').style.color = 'var(--gold)';
      box.querySelector('.upload-sub').style.display = 'none';
    } catch (err) {
      delete photos[id];
      input.value = '';
      box.querySelector('.upload-sub').textContent = 'Click or drag photo here';
      showError(esc(err.message));
    }
  };
  window.selPay = () => {}; // (payment buttons were removed — nothing is paid when listing)

  // ───────────── publish ─────────────
  window.submitListing = async () => {
    clearError();
    if (!['rt1', 'rt2', 'rt3'].every((id) => document.getElementById(id).checked)) { showError('Please tick all three boxes to confirm.'); return; }
    const s2 = step(2);
    const f = (l) => field(s2, l);
    const payload = {
      title: f('Property Title').value.trim(),
      description: f('Description').value.trim(),
      category: CATEGORY(f('Category').value),
      price: Number(f('Price').value),
      price_period: f('Per').value.toLowerCase(),
      bedrooms: f('Bedrooms').value,
      bathrooms: parseInt(f('Bathrooms').value, 10) || null,
      area_sqm: f('Area').value ? Number(f('Area').value) : null,
      neighbourhood: f('Neighbourhood').value,
      street: f('Street').value.trim(),
      amenities: [...s2.querySelectorAll('.filter-checkbox input:checked')].map((i) => i.parentElement.textContent.trim()),
      images: PHOTOS.filter(([id]) => photos[id]).map(([id, label]) => ({ data: photos[id], label })),
    };
    const btn = $('#publishBtn');
    btn.disabled = true; btn.textContent = 'Publishing…';
    const res = await API.properties.create(payload);
    if (!res.success) {
      btn.disabled = false; btn.textContent = '✓ Publish my property';
      showError(esc(res.message || 'Could not publish your property. Please try again.'));
      return;
    }
    const live = res.data.status === 'active';
    step(4).style.display = 'none';
    const ok = document.getElementById('regSuccess');
    ok.innerHTML = `<div class="reg-form-card" style="text-align:center;padding:48px 36px;">
      <div style="font-size:4rem;margin-bottom:1rem;">🎉</div>
      <h2 style="font-family:var(--font-display);font-size:2rem;color:var(--gold);margin-bottom:.5rem;">${live ? 'Your property is live!' : 'Property submitted!'}</h2>
      <p style="color:var(--muted);max-width:440px;margin:0 auto 1.6rem;line-height:1.7;">${esc(res.message)}</p>
      <div style="display:flex;justify-content:center;gap:1rem;flex-wrap:wrap;">
        ${live ? `<a href="listings.html#property:${esc(res.data.id)}" class="btn btn-gold">See my listing</a>` : ''}
        <a href="listings.html" class="btn btn-outline">Browse all listings</a>
        <a href="register-property.html" class="btn btn-outline">List another property</a>
      </div></div>`;
    ok.style.display = 'block';
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
})();

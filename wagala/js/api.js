// =====================================================
//  WAGALA ESTATE — website <-> server connector
//  Included on every page:  <script src="js/api.js"></script>
// =====================================================
const API = (() => {
  'use strict';

  // ---- Where is the server? ---------------------------------------------
  // * Website served by the Wagalla server (local or hosted) -> same address, "/api"
  // * Opened as a file, or from a plain static server (VS Code Live Server...) -> http://localhost:5050
  // * Need something else? Put  <script>window.WAGALA_API_BASE='https://...'</script>  before this file.
  const STATIC_DEV_PORTS = ['3000', '4200', '5173', '5500', '5501', '8000', '8080'];
  const isLocalHost = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  const sameOrigin = location.protocol.startsWith('http') && !(isLocalHost && STATIC_DEV_PORTS.includes(location.port));
  const BASE = window.WAGALA_API_BASE || (sameOrigin ? '/api' : 'http://localhost:5050/api');
  const ORIGIN = BASE.replace(/\/api$/, '');

  // ---- Small helpers -----------------------------------------------------
  // ALWAYS escape text that came from the database before putting it in HTML.
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (n) => Number(n || 0).toLocaleString('en-US');
  const PLACEHOLDER = 'data:image/svg+xml,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 200"><rect width="300" height="200" fill="#26261f"/>' +
    '<path d="M110 115l40-32 40 32v34h-26v-20h-28v20h-26z" fill="#C9A84C" opacity=".55"/></svg>');
  const assetUrl = (u) => (!u ? PLACEHOLDER : /^(https?:|data:)/i.test(u) ? u : ORIGIN + u);

  const CATEGORY = { house_rent: 'House for rent', studio: 'Studio', villa: 'Villa', duplex: 'Duplex', guest_house: 'Guest house', hotel: 'Hotel' };
  const LAND_USE = { residential: 'Residential', commercial: 'Commercial', agricultural: 'Agricultural', mixed: 'Mixed use' };
  const PERIOD = { month: '/ month', night: '/ night', year: '/ year' };
  const VIEW_LABEL = { front: 'Front view', back: 'Back view', top: 'Top view', living_room: 'Living room', bedroom: 'Bedroom', kitchen: 'Kitchen / bathroom', other: 'Photo' };

  // ---- Login state (stored in the browser) ------------------------------
  const getToken = () => localStorage.getItem('wge_token');
  const setToken = (t) => localStorage.setItem('wge_token', t);
  const clearToken = () => { localStorage.removeItem('wge_token'); localStorage.removeItem('wge_user'); };
  const getUser = () => { try { return JSON.parse(localStorage.getItem('wge_user') || 'null'); } catch { return null; } };
  const setUser = (u) => localStorage.setItem('wge_user', JSON.stringify(u));
  const isLoggedIn = () => !!getToken();
  const isAdmin = () => getUser()?.role === 'admin';
  const isOwner = () => ['owner', 'admin'].includes(getUser()?.role);

  // ---- Pop-up message ----------------------------------------------------
  function showNotification(message, type = 'success') {
    document.getElementById('wge-notification')?.remove();
    const el = document.createElement('div');
    el.id = 'wge-notification';
    el.setAttribute('role', 'status');
    el.style.cssText = `position:fixed;top:90px;right:20px;z-index:9999;padding:14px 22px;border-radius:4px;font-family:Outfit,sans-serif;
      font-size:.88rem;font-weight:500;max-width:360px;box-shadow:0 8px 32px rgba(0,0,0,.35);transition:opacity .4s;
      background:${type === 'success' ? '#C9A84C' : type === 'error' ? '#5A1E1E' : '#1E3A5F'};
      color:${type === 'success' ? '#0F0F0D' : '#FAF7F0'};border-left:4px solid ${type === 'success' ? '#A07832' : type === 'error' ? '#E87B7B' : '#7BB8E8'};`;
    el.textContent = message;
    document.body.appendChild(el);
    setTimeout(() => (el.style.opacity = '0'), 3600);
    setTimeout(() => el.remove(), 4100);
  }

  // ---- Talking to the server --------------------------------------------
  async function request(method, path, body = null) {
    const headers = { 'Content-Type': 'application/json' };
    const token = getToken();
    if (token) headers.Authorization = `Bearer ${token}`;
    let res;
    try {
      res = await fetch(BASE + path, { method, headers, body: body !== null && method !== 'GET' ? JSON.stringify(body) : undefined });
    } catch {
      return { success: false, network: true, message: "We can't reach the Wagalla server right now. Please check your internet connection and try again." };
    }
    let data;
    try { data = await res.json(); } catch { data = { success: false, message: `Unexpected response from the server (${res.status}).` }; }
    data.status = res.status;
    // A 401 on a normal request means the saved login expired (not a wrong password at the login form).
    if (res.status === 401 && token && !path.startsWith('/auth/login') && !path.startsWith('/auth/register')) {
      clearToken();
      showNotification('Your session has expired. Please log in again.', 'error');
    }
    return data;
  }
  const get = (path) => request('GET', path);
  const post = (path, body) => request('POST', path, body ?? {});
  const patch = (path, body) => request('PATCH', path, body ?? {});
  const del = (path) => request('DELETE', path);
  const qs = (params = {}) => {
    const u = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') u.set(k, v); });
    const s = u.toString();
    return s ? `?${s}` : '';
  };

  // ---- API groups --------------------------------------------------------
  const auth = {
    async register(data) { const r = await post('/auth/register', data); if (r.success) { setToken(r.data.token); setUser(r.data.user); } return r; },
    async login(email, password) { const r = await post('/auth/login', { email, password }); if (r.success) { setToken(r.data.token); setUser(r.data.user); } return r; },
    logout() { clearToken(); showNotification('You have been logged out.'); setTimeout(() => (location.href = 'index.html'), 700); },
    me: () => get('/auth/me'),
    updateProfile: (d) => patch('/auth/profile', d),
    changePassword: (d) => post('/auth/change-password', d),
    getUser, getToken, isLoggedIn, isAdmin, isOwner,
  };

  const listings = {
    list: (params) => get('/listings' + qs(params)),             // type=all|property|land + filters
    get: (type, id) => get(`/listings/${type}/${id}`),
  };
  const properties = { create: (d) => post('/properties', d), mine: () => get('/properties/my/listings'), update: (id, d) => patch(`/properties/${id}`, d), remove: (id) => del(`/properties/${id}`) };
  const lands = { create: (d) => post('/lands', d), mine: () => get('/lands/my/listings'), update: (id, d) => patch(`/lands/${id}`, d), remove: (id) => del(`/lands/${id}`) };
  const bookings = { slots: (propertyId, date) => get('/bookings/slots' + qs({ property_id: propertyId, date })), create: (d) => post('/bookings', d), mine: () => get('/bookings/my'), owner: () => get('/bookings/owner') };
  const enquiries = { create: (d) => post('/enquiries', d), contact: (d) => post('/contact', d) };
  const saved = { list: () => get('/saved'), toggle: (id, type) => post('/saved', { listing_id: id, listing_type: type }) };
  const alerts = { subscribe: (d) => post('/alerts/subscribe', d) };
  const blog = { posts: (p) => get('/blog/posts' + qs(p)), post: (slug) => get(`/blog/posts/${slug}`) };
  const forum = { threads: (p) => get('/forum/threads' + qs(p)), thread: (id) => get(`/forum/threads/${id}`), createThread: (d) => post('/forum/threads', d), reply: (id, d) => post(`/forum/threads/${id}/replies`, d), like: (id) => patch(`/forum/threads/${id}/like`) };
  const neighbourhoods = { reviews: (n) => get(`/neighbourhoods/${encodeURIComponent(n)}/reviews`), addReview: (n, d) => post(`/neighbourhoods/${encodeURIComponent(n)}/reviews`, d) };
  const admin = {
    dashboard: () => get('/admin/dashboard'), users: () => get('/admin/users'), toggleUser: (id) => patch(`/admin/users/${id}/toggle`),
    properties: (status) => get('/admin/properties' + qs({ status })), approveProperty: (id) => patch(`/admin/properties/${id}/approve`),
    rejectProperty: (id, reason) => patch(`/admin/properties/${id}/reject`, { reason }), featureProperty: (id) => patch(`/admin/properties/${id}/feature`),
    markRented: (id, amount) => patch(`/admin/properties/${id}/mark-rented`, { amount }),
    lands: (status) => get('/admin/lands' + qs({ status })), approveLand: (id) => patch(`/admin/lands/${id}/approve`),
    rejectLand: (id, reason) => patch(`/admin/lands/${id}/reject`, { reason }), featureLand: (id) => patch(`/admin/lands/${id}/feature`),
    markSold: (id, sale_price) => patch(`/admin/lands/${id}/mark-sold`, { sale_price }),
    bookings: (status) => get('/admin/bookings' + qs({ status })), confirmBooking: (id) => patch(`/admin/bookings/${id}/confirm`),
    cancelBooking: (id, reason) => patch(`/admin/bookings/${id}/cancel`, { reason }), completeBooking: (id) => patch(`/admin/bookings/${id}/complete`),
    markFeePaid: (id) => patch(`/admin/bookings/${id}/mark-paid`),
    enquiries: (status) => get('/admin/enquiries' + qs({ status })), markRead: (id) => patch(`/admin/enquiries/${id}/read`), contacts: () => get('/admin/contacts'),
    commissions: (status) => get('/admin/commissions' + qs({ status })), markCommissionPaid: (id, d) => patch(`/admin/commissions/${id}/mark-paid`, d),
  };

  // ---- Listing card (same look on the homepage, listings page, land page) ----
  // base = '' on listings.html itself, 'listings.html' elsewhere
  function cardHTML(x, base = '') {
    const land = x.type === 'land';
    const label = land ? `${LAND_USE[x.subtype] || ''} land`.trim() : (CATEGORY[x.subtype] || 'Property');
    const badges = [];
    if (x.is_featured) badges.push('<span class="badge badge-gold">Featured</span>');
    badges.push(`<span class="badge ${land ? 'badge-green' : 'badge-blue'}">${esc(label)}</span>`);
    if (x.is_eco) badges.push('<span class="badge badge-green">🌿 Eco</span>');
    const meta = [];
    if (land) {
      if (x.document_type) meta.push(`📜 ${esc(x.document_type)}`);
      if (x.negotiable === 'no') meta.push('🔒 Fixed price');
    } else {
      if (x.bedrooms !== null && x.bedrooms !== undefined) meta.push(x.bedrooms === 0 ? '🛏 Studio' : `🛏 ${x.bedrooms} ${x.bedrooms === 1 ? 'bed' : 'beds'}`);
      if (x.bathrooms) meta.push(`🚿 ${x.bathrooms} bath`);
      if (x.area_sqm) meta.push(`📐 ${fmt(x.area_sqm)} m²`);
    }
    return `<a class="lcard" href="${esc(`${base}#${x.type}:${x.id}`)}" data-type="${esc(x.type)}" data-id="${esc(x.id)}">
      <div class="lcard-img">
        <img src="${esc(assetUrl(x.image))}" alt="${esc(x.title)}" loading="lazy" onerror="this.onerror=null;this.src='${PLACEHOLDER}'">
        <div class="lcard-badges">${badges.join('')}</div>
        ${land && x.area_sqm ? `<span class="lcard-chip">${fmt(x.area_sqm)} m²</span>` : ''}
      </div>
      <div class="lcard-body">
        <div class="lcard-price">${fmt(x.price)}<small>FCFA ${land ? '' : esc(PERIOD[x.price_period] || '')}</small></div>
        <h3 class="lcard-title">${esc(x.title)}</h3>
        <p class="lcard-loc">📍 ${esc(x.neighbourhood)}, ${esc(x.city || 'Yaoundé')}</p>
        ${meta.length ? `<div class="lcard-meta">${meta.map((m) => `<span>${m}</span>`).join('')}</div>` : ''}
      </div>
    </a>`;
  }
  const skeletonHTML = (n = 6) => Array.from({ length: n }, () =>
    '<div class="lcard skeleton"><div class="lcard-img"></div><div class="lcard-body"><div class="sk-line w60"></div><div class="sk-line"></div><div class="sk-line w40"></div></div></div>').join('');

  // ---- Photos: shrink in the browser before uploading ---------------------
  // A 5 MB phone photo becomes ~150-250 KB, so uploads are fast and the database stays small.
  function compressImage(file, { maxSide = 1280, quality = 0.82, maxBytes = 1.3 * 1024 * 1024 } = {}) {
    return new Promise((resolve, reject) => {
      if (!file || !/^image\//.test(file.type)) return reject(new Error('Please choose a photo (JPEG, PNG or WebP).'));
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
        const w = Math.max(1, Math.round(img.naturalWidth * scale));
        const h = Math.max(1, Math.round(img.naturalHeight * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w; canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        let q = quality;
        let out = canvas.toDataURL('image/jpeg', q);
        while (out.length * 0.75 > maxBytes && q > 0.4) { q -= 0.1; out = canvas.toDataURL('image/jpeg', q); }
        if (out.length * 0.75 > maxBytes) return reject(new Error('That photo is too large. Please choose a smaller one.'));
        resolve(out);
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("We couldn't read that photo. Please use a JPEG or PNG image.")); };
      img.src = url;
    });
  }

  // ---- Navigation: show Logout when logged in ------------------------------
  function updateNav() {
    const link = document.getElementById('navLoginLink');
    if (link && isLoggedIn()) {
      link.textContent = 'Logout';
      link.setAttribute('href', '#');
      link.addEventListener('click', (e) => { e.preventDefault(); auth.logout(); });
    }
  }
  document.addEventListener('DOMContentLoaded', updateNav);
  window.toggleMenu = window.toggleMenu || (() => document.getElementById('navLinks')?.classList.toggle('open'));

  return {
    BASE, auth, listings, properties, lands, bookings, enquiries, saved, alerts, blog, forum, neighbourhoods, admin,
    get, post, patch, del, qs,
    esc, fmt, assetUrl, PLACEHOLDER, CATEGORY, LAND_USE, PERIOD, VIEW_LABEL,
    cardHTML, skeletonHTML, compressImage, showNotification, updateNav,
    formatPrice: (n, period = '') => `${fmt(n)} FCFA${period ? ' ' + period : ''}`,
  };
})();
window.API = API;

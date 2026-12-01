// =====================================================
//  WAGALA ESTATE — book a property viewing
//  Real properties, real time slots (no double-booking), booking saved in the database.
// =====================================================
(() => {
  'use strict';
  const { esc, fmt, assetUrl } = API;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const panel = (n) => document.getElementById('stepPanel' + n);

  function field(root, labelStart) {
    for (const g of root.querySelectorAll('.form-group')) {
      const l = g.querySelector('label');
      if (l && l.textContent.trim().toLowerCase().startsWith(labelStart.toLowerCase())) return g.querySelector('input,select,textarea');
    }
    return null;
  }

  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const props = new Map();                 // id -> listing summary
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const lastDay = new Date(today.getTime() + 120 * 86400000);
  const view = { y: today.getFullYear(), m: today.getMonth() };
  const pick = { date: null, time: null };
  const ymd = (y, m, d) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const pretty = (s) => { const [y, m, d] = s.split('-').map(Number); return `${d} ${MONTHS[m - 1].slice(0, 3)} ${y}`; };

  // ───────────── messages ─────────────
  function clearError() { $('#bkError')?.remove(); }
  function showError(html, n) {
    clearError();
    const el = document.createElement('div');
    el.id = 'bkError';
    el.setAttribute('role', 'alert');
    el.style.cssText = 'background:rgba(90,30,30,.4);border:1px solid rgba(232,123,123,.35);border-radius:3px;padding:12px 16px;font-size:.86rem;color:#E87B7B;margin-bottom:1.2rem;line-height:1.6;';
    el.innerHTML = html;
    (panel(n) || panel(1)).prepend(el);
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  // ───────────── step 1: choose a property ─────────────
  const select = $('#bkProperty');
  function updateSummary() {
    const p = props.get(select.value);
    if (!p) return;
    $('.summary-prop-img').src = assetUrl(p.image);
    $('.summary-prop-name').textContent = p.title;
    $('.summary-prop-loc').textContent = `📍 ${p.neighbourhood}, Yaoundé`;
  }
  select.addEventListener('change', () => { updateSummary(); pick.date = pick.time = null; resetSlots(); $('#sumDate').textContent = $('#sumTime').textContent = '—'; });

  async function loadProperties() {
    const res = await API.listings.list({ type: 'property', limit: 48, sort: 'newest' });
    if (!res.success) {
      select.innerHTML = '<option value="">Could not load properties</option>';
      showError(esc(res.message), 1);
      return;
    }
    res.data.listings.forEach((p) => props.set(p.id, p));
    if (!props.size) {
      select.innerHTML = '<option value="">No properties available right now</option>';
      panel(1).querySelector('.btn-gold').disabled = true;
      return;
    }
    select.innerHTML = '<option value="">— Choose a property —</option>' + [...props.values()]
      .map((p) => `<option value="${esc(p.id)}">${esc(p.title)} — ${esc(p.neighbourhood)} (${fmt(p.price)} FCFA ${esc(API.PERIOD[p.price_period] || '')})</option>`).join('');
    const wanted = new URLSearchParams(location.search).get('property');
    if (wanted && props.has(wanted)) { select.value = wanted; updateSummary(); }
  }

  // ───────────── step 2: calendar + time slots ─────────────
  function renderCal() {
    $('#calMonthYear').textContent = `${MONTHS[view.m]} ${view.y}`;
    const first = new Date(view.y, view.m, 1).getDay();
    const days = new Date(view.y, view.m + 1, 0).getDate();
    let html = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => `<div class="cal-day-header">${d}</div>`).join('');
    for (let i = 0; i < first; i++) html += '<div class="cal-day empty"></div>';
    for (let d = 1; d <= days; d++) {
      const dt = new Date(view.y, view.m, d);
      const key = ymd(view.y, view.m, d);
      const off = dt < today || dt > lastDay;
      html += `<div class="cal-day ${off ? 'unavailable' : 'available'} ${key === pick.date ? 'selected' : ''} ${+dt === +today ? 'today' : ''}" ${off ? '' : `data-date="${key}"`}>${d}</div>`;
    }
    $('#calGrid').innerHTML = html;
  }
  window.prevMonth = () => { if (view.y > today.getFullYear() || view.m > today.getMonth()) { view.m--; if (view.m < 0) { view.m = 11; view.y--; } renderCal(); } };
  window.nextMonth = () => { view.m++; if (view.m > 11) { view.m = 0; view.y++; } renderCal(); };

  function resetSlots() {
    $('#timeSlots').innerHTML = '<p style="grid-column:1/-1;font-size:.84rem;color:var(--muted)">Choose a date above to see the available times.</p>';
    $('#selectedDateLabel').textContent = 'Select a date above';
    renderCal();
  }

  $('#calGrid').addEventListener('click', async (e) => {
    const cell = e.target.closest('[data-date]');
    if (!cell) return;
    if (!select.value) { showError('Please choose a property first (step 1).', 2); return; }
    clearError();
    pick.date = cell.dataset.date; pick.time = null;
    $('#sumDate').textContent = pretty(pick.date); $('#sumTime').textContent = '—';
    $('#selectedDateLabel').textContent = pretty(pick.date);
    renderCal();
    const box = $('#timeSlots');
    box.innerHTML = '<p style="grid-column:1/-1;font-size:.84rem;color:var(--muted)">Loading times…</p>';
    const res = await API.bookings.slots(select.value, pick.date);
    if (pick.date !== cell.dataset.date) return;
    if (!res.success) { box.innerHTML = `<p style="grid-column:1/-1;font-size:.84rem;color:#E87B7B">${esc(res.message)}</p>`; return; }
    box.innerHTML = res.data.map((s) => `<button type="button" class="time-slot ${s.available ? '' : 'booked'}" data-time="${s.time}" ${s.available ? '' : 'disabled'}>${esc(s.label)}</button>`).join('');
  });

  $('#timeSlots').addEventListener('click', (e) => {
    const b = e.target.closest('.time-slot[data-time]');
    if (!b || b.disabled) return;
    pick.time = b.dataset.time;
    $$('.time-slot').forEach((x) => x.classList.toggle('selected', x === b));
    $('#sumTime').textContent = b.textContent;
  });

  // ───────────── step 3: your details ─────────────
  const d3 = panel(3);
  field(d3, 'Nationality')?.closest('.form-group')?.remove(); // not needed
  const me = API.auth.getUser();
  if (me) {
    field(d3, 'First Name').value = me.first_name || '';
    field(d3, 'Last Name').value = me.last_name || '';
    field(d3, 'Phone').value = me.phone || '';
    field(d3, 'Email').value = me.email || '';
  }

  // ───────────── navigation between steps ─────────────
  function validate(n) {
    if (n === 1 && !select.value) return 'Please choose the property you would like to visit.';
    if (n === 2 && !pick.date) return 'Please choose a date for your visit.';
    if (n === 2 && !pick.time) return 'Please choose a time slot.';
    if (n === 3) {
      if (!field(d3, 'First Name').value.trim() || !field(d3, 'Last Name').value.trim()) return 'Please enter your first and last name.';
      if (field(d3, 'Phone').value.trim().length < 8) return 'Please enter a phone number we can reach you on.';
      const em = field(d3, 'Email').value.trim();
      if (em && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) return 'That email address does not look right.';
    }
    return null;
  }
  window.nextStep = (n) => {
    clearError();
    const err = validate(n);
    if (err) return showError(esc(err), n);
    panel(n).style.display = 'none';
    panel(n + 1).style.display = 'block';
    $$('.booking-step').forEach((s, i) => { s.classList.toggle('active', i === n); s.classList.toggle('done', i < n); });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  window.prevStep = (n) => {
    clearError();
    panel(n).style.display = 'none';
    panel(n - 1).style.display = 'block';
    $$('.booking-step').forEach((s, i) => { s.classList.toggle('active', i === n - 2); s.classList.toggle('done', i < n - 2); });
  };
  window.updateSummary = updateSummary;
  window.selectPayment = () => {};

  // ───────────── step 4: save the booking ─────────────
  window.confirmBooking = async () => {
    clearError();
    const btn = $('#bkConfirm');
    btn.disabled = true; btn.textContent = 'Booking…';
    const res = await API.bookings.create({
      property_id: select.value,
      customer_name: `${field(d3, 'First Name').value.trim()} ${field(d3, 'Last Name').value.trim()}`,
      customer_phone: field(d3, 'Phone').value.trim(),
      customer_email: field(d3, 'Email').value.trim() || undefined,
      visit_date: pick.date, visit_time: pick.time,
      notes: field(d3, 'Additional Notes').value.trim() || undefined,
      payment_method: $('#bkPayMethod').value,
      payment_ref: $('#bkPayRef').value.trim() || undefined,
    });
    btn.disabled = false; btn.textContent = '✓ Confirm Booking';
    if (!res.success) {
      if (res.status === 409) {                       // someone took the slot a moment ago
        showError(esc(res.message), 4);
        pick.time = null; $('#sumTime').textContent = '—';
        panel(4).style.display = 'none'; panel(2).style.display = 'block';
        $(`[data-date="${pick.date}"]`)?.click();
        return;
      }
      return showError(esc(res.message), 4);
    }
    const b = res.data;
    panel(4).style.display = 'none';
    $('.booking-steps').style.display = 'none';
    const done = $('#stepSuccess');
    done.innerHTML = `<div class="booking-form-card" style="text-align:center;padding:48px 36px;">
      <div style="font-size:4rem;margin-bottom:1rem;">🎉</div>
      <h2 style="font-size:2rem;color:var(--gold);font-family:var(--font-display);margin-bottom:.5rem;">Booking received!</h2>
      <p style="color:var(--muted);margin-bottom:1.5rem;line-height:1.7;">Thank you! Our agent will contact you shortly on <strong style="color:var(--ivory)">${esc(field(d3, 'Phone').value.trim())}</strong> with the payment details for the ${fmt(b.visiting_fee)} FCFA visiting fee. Your visit on <strong style="color:var(--ivory)">${esc(pretty(b.visit_date))} at ${esc($('#sumTime').textContent)}</strong> is confirmed once the fee is received.</p>
      <div style="background:rgba(201,168,76,.08);border:1px solid rgba(201,168,76,.25);border-radius:4px;padding:20px;margin-bottom:1.5rem;">
        <div style="font-size:.7rem;letter-spacing:.18em;text-transform:uppercase;color:var(--muted);margin-bottom:.8rem;">Booking reference</div>
        <div style="font-family:var(--font-display);font-size:1.6rem;color:var(--gold);font-weight:700;">${esc(b.reference)}</div>
      </div>
      <a href="listings.html" class="btn btn-outline-gold">Browse more properties</a></div>`;
    done.style.display = 'block';
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // ───────────── start ─────────────
  renderCal();
  loadProperties();
})();

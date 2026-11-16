/*
 * app.js — the Duty Chain View page. All rules live in rules.js; this file only
 * keeps the chain, draws it, and wires up the inputs and column checkboxes.
 */
(function () {
  'use strict';
  const R = window.DutyRules;
  const STORE_KEY = 'dutychain.chain.v2';
  const COLS_KEY = 'dutychain.columns.v1';

  /* ---------- Duty sheet columns (letter = column on the Duty sheet) ---------- */
  const COLS = [
    { k: 'ci', label: 'Check-in', group: 'Inputs', x: 'B', f: 'clock' },
    { k: 'on', label: 'On block', group: 'Inputs', x: 'C', f: 'clock' },
    { k: 'sectors', label: 'Sectors', group: 'Inputs', x: 'D' },
    { k: 'ext', label: 'Duty type', group: 'Inputs', x: 'I', f: 'yn' },
    { k: 'woclTz', label: 'WOCL TZ', group: 'Inputs', x: 'G' },
    { k: 'hb', label: 'HB', group: 'Inputs', x: 'H', f: 'yn' },
    { k: 'tzr', label: 'TZR', group: 'Check', x: 'F', f: 'tzr', txt: 1 },
    { k: 'utcOffset', label: 'UTC offset', group: 'Check', x: 'J', f: 'offset', hidden: true },
    { k: 'localStart', label: 'Local FDP start', group: 'Check', x: 'K', f: 'tod', hidden: true },
    { k: 'localEnd', label: 'Local FDP end', group: 'Check', x: 'L', f: 'tod', hidden: true },
    { k: 'woclOverlap', label: 'WOCL overlap', group: 'Check', x: 'M', f: 'dur', cardOnly: true },
    { k: 'woclDed', label: 'WOCL deduction', group: 'Check', x: 'N', f: 'dur', cardOnly: true },
    { k: 'co', label: 'CO', group: 'Duty', home: 'Maximum FDP', x: 'P', f: 'clock', hidden: true },
    { k: 'fdp', label: 'FDP', group: 'Duty', home: 'Maximum FDP', x: 'Q', f: 'dur' },
    { k: 'duty', label: 'Duty', group: 'Duty', home: 'Maximum FDP', x: 'R', f: 'dur' },
    { k: 'baseMax', label: 'Base max FDP', group: 'Maximum FDP', x: 'S', f: 'dur', hidden: true },
    { k: 'sectorDed', label: 'Sector deduction', group: 'Maximum FDP', x: 'T', f: 'dur', hidden: true },
    { k: 'maxFdp', label: 'Max FDP allowed', group: 'Maximum FDP', x: 'U', f: 'dur' },
    { k: 'status', label: 'Status', group: 'Maximum FDP', x: 'V', f: 'status', txt: 1 },
    { k: 'margin', label: 'Margin', group: 'Maximum FDP', x: 'W', f: 'signed' },
    { k: 'marginNoExt', label: 'Margin w/o Ext', group: 'Maximum FDP', x: 'X', f: 'signed' },
    { k: 'eciMin', label: 'Earliest CI (min rest)', group: 'Minimum rest', x: 'Y', f: 'clock' },
    { k: 'eciCp', label: 'Earliest CI w/ CP', group: 'Minimum rest', x: 'Z', f: 'clock' },
    { k: 'depType', label: 'Departure type', group: 'Departure', x: 'AA', txt: 1 },
    { k: 'earliestDep', label: 'Earliest departure', group: 'Departure', x: 'AC', f: 'clock' },
    { k: 'schedCi', label: 'Scheduled check-in', group: 'Next duty', x: 'AD', f: 'clock' },
    { k: 'buffer', label: 'Buffer', group: 'Next duty', x: 'AE', f: 'signed' },
    { k: 'maxTz', label: 'Max TZ crossed', group: 'TZR input', x: 'AF' }
  ];
  const COL = Object.fromEntries(COLS.map(c => [c.k, c]));
  const HIDDEN = COLS.filter(c => c.hidden);

  // Latest on-block shown on the timeline: off | duty | rest | binding
  const lobMode = 'binding';   // the timeline always shows the binding limit
  function lobPick(r) {
    if (lobMode === 'off' || !r || !r.lob) return null;
    const L = r.lob;
    if (lobMode === 'duty') return Object.assign({ by: 'FDP' }, L.duty);
    if (lobMode === 'rest') return L.rest ? Object.assign({ by: 'Rest' }, L.rest) : null;
    return Object.assign({ by: L.by }, L.binding);
  }
  // Earliest check-in (the Excel Quick Check "solve for earliest check-in"), flights where they are
  function eciHTML(r) {
    if (!r.complete || !r.eci) return '';
    const E = r.eci;
    const show = (x, label) => {
      if (!x) return `<div class="kv"><dt>${label}</dt><dd><span class="muted">no duty before</span></dd></div>`;
      if (x.open) return `<div class="kv"><dt>${label}</dt><dd><span class="muted">no limit</span></dd></div>`;
      if (x.t == null) return `<div class="kv"><dt>${label}</dt><dd><span class="tone-bad">not possible</span></dd></div>`;   // (binding when the rest after is short at any check-in)
      const room = r.ci - x.t;   // > 0: the check-in could be this much earlier
      return `<div class="kv"><dt>${label}</dt><dd${x.none ? ' title="Later than leg 1 off-block minus the standard report: not reachable with this departure"' : ''}>${clock(x.t, r.dateAbs, r, firstDep(r))}${x.none ? ' <span class="tone-bad lob-none">after the latest report</span>' : ''} <span class="lob-room ${room < 0 ? 'tone-bad' : ''}">${signed(room)}</span></dd></div>`;
    };
    const after = !E.restAfter ? `<div class="kv"><dt>Rest after</dt><dd><span class="muted">no next check-in</span></dd></div>`
      : E.restAfter.none && E.restAfter.t == null ? `<div class="kv"><dt>Rest after</dt><dd><span class="tone-bad">short at any check-in</span></dd></div>`
      : show(E.restAfter, 'Rest after');
    return `<section class="calc-group lob-group"><h3>Earliest check-in <span class="muted lob-sub">flights fixed</span></h3><dl>
      ${show(E.fdp, 'FDP')}
      ${E.dp ? show(E.dp, 'DP') : ''}
      ${show(E.rest, 'Rest before')}
      ${after}
      ${show(E.binding, `Binding <span class="lob-by">${esc(E.by)}</span>`)}
    </dl></section>`;
  }
  function lobHTML(r) {
    if (!r.complete || !r.lob) return '';
    const L = r.lob;
    const show = (x, label) => {
      if (!x) return `<div class="kv"><dt>${label}</dt><dd><span class="muted">no next duty</span></dd></div>`;
      if (x.none && x.t == null) return `<div class="kv"><dt>${label}</dt><dd><span class="tone-bad">none</span></dd></div>`;
      if (x.open) return `<div class="kv"><dt>${label}</dt><dd><span class="muted">no limit</span></dd></div>`;
      const room = x.t - r.on;
      return `<div class="kv"><dt>${label}</dt><dd${x.none ? ' title="Not reachable: this on-block is before the last leg departs. Move the flights earlier, the next check-in later, or shorten the duty."' : ''}>${clock(x.t, r.dateAbs, r, lastArr(r))}${x.none ? ' <span class="tone-bad lob-none">before departure</span>' : ''} <span class="lob-room ${room < 0 ? 'tone-bad' : room < R.REF.Watch_Threshold ? 'tone-watch' : ''}">${signed(room)}</span></dd></div>`;
    };
    return `<section class="calc-group lob-group"><h3>Latest on-block <span class="muted lob-sub">last leg</span></h3><dl>
      ${show(L.fdp || L.duty, 'FDP only')}
      ${L.dp ? show(L.dp, 'DP only') : ''}
      ${show(L.rest, 'Rest only')}
      ${show(L.binding, `Binding <span class="lob-by">${esc(L.by)}</span>`)}
    </dl></section>`;
  }

  // The day report. Extra (hidden-on-the-sheet) columns sit in their home group
  // and only show when ticked.
  const CARD_GROUPS = [
    ['Maximum FDP', ['fdp', 'duty', 'co', 'baseMax', 'sectorDed', 'maxFdp', 'margin', 'marginNoExt']],
    ['Minimum rest', ['eciMin', 'eciCp', 'depType', 'earliestDep', 'schedCi', 'buffer']],
    ['Check', ['tzDiffRow', 'tzr', 'utcOffset', 'localStart', 'localEnd', 'woclOverlap', 'woclDed']]
  ];

  /* ---------- state ---------- */
  function addDays(iso, n) {
    const d = new Date(iso + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  }
  function todayIso() {
    const d = new Date();
    return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())).toISOString().slice(0, 10);
  }
  const leg = (type, from, to, off, on) => ({ type, from, to, off: off || '', on: on || '' });
  const dutyDefaults = () => ({ ci: '', ciExtra: '', checkout: '', checkoutMandatory: false, tz: '', maxTz: '', woclTz: R.REF.Default_TZ, woclAcclimatized: false, hb: false, ext: false, dutyType: 'std', breakAfter: 0, ci2: '', nextType: 'PAX', nextCi: '' });
  const estDefaults = () => ({ speedKt: R.ESTIMATE.speedKt, allowance: R.ESTIMATE.allowance, turnaround: R.ESTIMATE.turnaround });

  function example() {
    const d0 = todayIso();
    return {
      est: estDefaults(),
      days: [
        { ...dutyDefaults(), date: d0, legs: [
          leg('Ferry', 'EDDB', 'LEMD', '06:00'),
          leg('PAX', 'LEMD', 'EGLF')] },
        { ...dutyDefaults(), date: addDays(d0, 1), legs: [
          leg('PAX', 'EGLF', 'OMDB', '09:00')] },
        { ...dutyDefaults(), date: addDays(d0, 2), ci: '09:00', hb: true, legs: [
          leg('PAX', 'OMDB', 'EDDB')] }
      ]
    };
  }

  function loadJSON(key) { try { return JSON.parse(localStorage.getItem(key)); } catch (e) { return null; } }
  function saveJSON(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch (e) { /* storage unavailable */ } }

  // Tidy one chain as it is loaded (older saves, missing fields)
  function normalize(st) {
    if (!st || !Array.isArray(st.days) || !st.days.length) st = example();
    st.est = Object.assign(estDefaults(), st.est || {});
    st.days.forEach(d => {
      d.tz = '';   // time zones crossed is always calculated from the airports
      if (!d.dutyType) d.dutyType = d.ext ? 'ext' : 'std';
    });
    // 2nd check-in of a split duty: 'locked' (leg off-block − report time) or 'typed' (its own time)
    st.ci2Mode = st.ci2Mode === 'typed' ? 'typed' : 'locked';
    if (!st.tzAuto) {
      st.days.forEach(d => { if (!d.woclTz || d.woclTz === 'CEST' || d.woclTz === 'CET') d.woclTz = 'AUTO'; });
      st.tzAuto = true;
    }
    return st;
  }

  // Chains are kept as tabs. A chain saved before tabs existed becomes tab 1.
  const TABS_KEY = 'dutychain.tabs.v1';
  let tabs = loadJSON(TABS_KEY);
  if (!tabs || !Array.isArray(tabs.list) || !tabs.list.length) tabs = { active: 0, list: [{ id: 1, state: loadJSON(STORE_KEY) }] };
  tabs.list.forEach((t, k) => { t.state = normalize(t.state); if (!t.id) t.id = k + 1; });
  tabs.active = Math.max(0, Math.min(tabs.list.length - 1, +tabs.active || 0));
  let state = tabs.list[tabs.active].state;

  const estOf = () => Object.assign({}, state.est, { ci2Mode: state.ci2Mode });
  let shown = new Set((loadJSON(COLS_KEY) || []).filter(k => COL[k] && COL[k].hidden));
  const isVisible = k => !COL[k] || !COL[k].hidden || shown.has(k);
  let quiet = false;   // true while trying a move out (no saving, no redraw)
  const save = () => { if (quiet) return; tabs.list[tabs.active].state = state; saveJSON(TABS_KEY, tabs); };

  /* ---------- formatting ---------- */
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = n => String(n).padStart(2, '0');
  function hm(abs) { const m = R.mod(Math.round(abs)); return pad(Math.floor(m / 60)) + ':' + pad(m % 60); }
  const dur = R.fmtDur;
  const signed = m => (m >= 0 ? '+' : '-') + dur(Math.abs(m));
  const dayShift = (abs, dateAbs) => Math.floor(abs / R.DAY) - Math.floor(dateAbs / R.DAY);

  /* ---------- which time zone times are shown in: UTC, homebase (the day's WOCL TZ) or airport local ----------
     Typed times are always UTC; only what is displayed changes. */
  const VIEW_TZ_KEY = 'dutychain.viewTz';
  let viewTz = 'utc';
  // the page switches between UTC and airport local time only (the old Homebase view now opens as Local)
  try { const v = localStorage.getItem(VIEW_TZ_KEY); if (v === 'home' || v === 'local') viewTz = 'local'; } catch (e) { /* storage unavailable */ }
  const tzFmt = new Map(), tzOff = new Map(), tzName = new Map();
  // offset (minutes) of an IANA zone at a moment, with summer time
  function ianaOffset(tz, abs) {
    const key = tz + '|' + Math.floor(abs / 60);
    if (tzOff.has(key)) return tzOff.get(key);
    let f = tzFmt.get(tz);
    if (f === undefined) {
      try { f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }); } catch (e) { f = null; }
      tzFmt.set(tz, f);
    }
    let off = null;
    if (f) {
      const p = {};
      f.formatToParts(new Date(Math.floor(abs / 60) * 60 * 60000)).forEach(x => { p[x.type] = x.value; });
      off = Math.round(Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute) / 60000 - Math.floor(abs / 60) * 60);
    }
    tzOff.set(key, off);
    return off;
  }
  // short zone name at a moment (CET / CEST / GMT+4)
  function ianaName(tz, abs) {
    const key = tz + '|' + Math.floor(abs / R.DAY);
    if (tzName.has(key)) return tzName.get(key);
    let n = '';
    try {
      const part = new Intl.DateTimeFormat('en-GB', { timeZone: tz, timeZoneName: 'short' }).formatToParts(new Date(abs * 60000)).find(x => x.type === 'timeZoneName');
      n = part ? part.value : '';
    } catch (e) { n = ''; }
    tzName.set(key, n);
    return n;
  }
  function aptOffset(apt, abs) {
    if (!apt) return null;
    if (apt.tz) { const o = ianaOffset(apt.tz, abs); if (o != null) return o; }
    return Number.isFinite(apt.std) ? apt.std * 60 : null;
  }
  // A local clock time at an airport (given as if it were UTC) → UTC, with the airport's summer or winter
  // offset on that date. The offset is checked a second time at the UTC moment, so times close to a
  // summer-time change get the right one.
  function localToUtc(abs, aptCode) {
    const apt = R.airport(aptCode);
    if (!apt) return abs;
    const o1 = aptOffset(apt, abs);
    if (o1 == null) return abs;
    const o2 = aptOffset(apt, abs - o1);
    return abs - (o2 != null ? o2 : o1);
  }
  const homeOffset = r => { const o = r ? R.utcOffset(r.woclTz) : null; return o == null ? 0 : o * 60; };
  // { off, label } for a time shown in the current view
  function viewOf(abs, r, apt) {
    if (viewTz === 'home' && r) return { off: homeOffset(r), label: r.woclTz || 'HB' };
    if (viewTz === 'local' && apt) {
      const o = aptOffset(apt, abs);
      if (o != null) {
        const n = apt.tz ? ianaName(apt.tz, abs) : '';
        return { off: o, label: n || 'UTC' + (o >= 0 ? '+' : '') + (o / 60) };
      }
    }
    return { off: 0, label: 'UTC' };
  }
  const vt = (abs, r, apt) => hm(abs + viewOf(abs, r, apt).off);              // clock time in the view
  const vtz = (abs, r, apt) => { const v = viewOf(abs, r, apt); return hm(abs + v.off) + (viewTz === 'utc' ? '' : ' ' + v.label); };
  // airports for a duty: first departure, last arrival, and each leg's ends
  const depApt = (r, j) => r && r.legTimes && r.legTimes[j] ? r.legTimes[j].from : null;
  const arrApt = (r, j) => r && r.legTimes && r.legTimes[j] ? r.legTimes[j].to : null;
  const firstDep = r => depApt(r, 0);
  const lastArr = r => r && r.legTimes && r.legTimes.length ? arrApt(r, r.legTimes.length - 1) : null;

  function clock(abs, dateAbs, r, apt) {
    const v = viewOf(abs, r, apt);
    const shift = dayShift(abs + v.off, dateAbs);
    const zone = viewTz !== 'utc' ? `<small class="tzl">${esc(v.label)}</small>` : '';
    return `<span class="t">${hm(abs + v.off)}</span>${zone}${shift ? `<sup class="shift" title="${shift > 0 ? shift + ' day(s) later' : 'day before'}">${shift > 0 ? '+' : ''}${shift}</sup>` : ''}`;
  }
  const dash = '<span class="muted">- - -</span>';
  // the on-block at which FDP reaches Max FDP (a valid split's break does not count as FDP)
  const fdpLimit = r => r.ci + r.maxFdp + (r.splitValid ? r.gap : 0);
  const pillTone = v => v < 0 ? 'tone-bad' : v < R.REF.Watch_Threshold ? 'tone-watch' : 'tone-ok';
  const LOCK_SVG = '<svg class="lock-ico" viewBox="0 0 12 14" aria-hidden="true"><rect x="1.5" y="6" width="9" height="7" rx="1.5"/><path d="M3.5 6V4.2a2.5 2.5 0 0 1 5 0V6"/></svg>';
  const hours = h => (Number.isInteger(h) ? h : h.toFixed(1)) + ' h';

  const SEVERITY = s => !s ? -1 : s === 'OK' ? 0 : s.startsWith('Observe') ? 1 : 2;
  const TONE = ['tone-ok', 'tone-watch', 'tone-bad'];
  const statusTone = s => TONE[SEVERITY(s)] || '';

  // value of column `k` for result `r`, as HTML
  function cell(k, r) {
    if (k === 'tzDiffRow') {
      return r.tzDiff == null ? dash : `<span class="${r.tzDiff >= R.REF.TZR_Threshold ? 'tone-watch' : ''}">${hours(r.tzDiff)}</span>`;
    }
    const c = COL[k];
    if (['eciMin', 'eciCp', 'eciApplied', 'earliestDep'].includes(k) && r.restError) {
      return `<span class="tone-watch">${esc(r.restError)}</span>`;
    }
    const v = r[k];
    if (v == null || v === '' || (typeof v === 'number' && Number.isNaN(v))) {
      if (k === 'schedCi') return '<span class="muted">not set</span>';
      if (k === 'maxTz') return '<span class="muted">-</span>';
      return dash;
    }
    if (k === 'ext' && r.splitValid) return `<span class="split-tag">${esc(r.breakType)}</span>`;
    if (k === 'fdp' && r.splitValid) {
      return `${dur(v)} <span class="auto-tag" title="1st part ${dur(r.fdp1)} + 2nd part ${dur(r.fdp2)}; the ${dur(r.gap)} break is left out">break excluded</span>`;
    }
    const apt = k === 'ci' ? firstDep(r) : lastArr(r);
    if (k === 'eciCp' && r.posOnly && v != null) {
      return `${clock(v, r.dateAbs, r, apt)} <span class="auto-tag" title="No company-policy rest after a Positioning-only duty">no CP</span>`;
    }
    if (k === 'co' && r.lateCheckout > 0) {
      return `${clock(v, r.dateAbs, r, apt)} <span class="auto-tag co-tag${r.coOps ? ' ops' : ''}" title="${r.coOps ? 'Late check-out for an operational need: full CP rest from the late check-out' : 'Late check-out: taken off the CP rest'}">${r.coOps ? 'ops' : 'late'} +${dur(r.lateCheckout)}</span>`;
    }
    if (k === 'eciCp' && r.cpCut > 0) {
      return `${clock(v, r.dateAbs, r, apt)} <span class="auto-tag" title="CP rest ${dur(r.cpFull)} − ${dur(r.cpCut)} late check-out">CP −${dur(r.cpCut)}</span>`;
    }
    switch (c.f) {
      case 'clock': return clock(v, r.dateAbs, r, apt);
      case 'tod': return `<span class="t">${hm(v)}</span>`;
      case 'dur': return dur(v);
      case 'signed':
        if (k === 'buffer' || k === 'margin' || k === 'marginNoExt') {
          return `<span class="buf ${v < 0 ? 'tone-bad' : v < R.REF.Watch_Threshold ? 'tone-watch' : 'tone-ok'}">${signed(v)}</span>`;
        }
        return `<span class="${v < 0 ? 'tone-bad' : ''}">${signed(v)}</span>`;
      case 'offset': return (v > 0 ? '+' : '') + v;
      case 'yn': return v ? 'Y' : 'N';
      case 'status': return `<span class="pill ${statusTone(v)}">${esc(v)}</span>`;
      case 'tzr': {
        // one Yes / No column; the time zones crossed are in the tooltip
        const tip = esc(`Time zones crossed: ${r.tzCrossed || '-'}${r.tzPair ? ' (' + r.tzPair + ')' : ''}`);
        if (v.startsWith('TZR')) return `<span class="tone-watch" title="${tip} · TZR rest applied">Yes</span>`;
        if (v === 'No') return `<span title="${tip}">No</span>`;
        return `<span class="tone-watch">${esc(v)}</span>`;
      }
      case 'wocl': return v.startsWith('YES') ? `<span class="tone-watch">${esc(v)}</span>` : esc(v);
      default:
        if (k === 'tzCrossed') return v === 'Less than 4' ? esc(v) : `<span class="tone-watch">${esc(v)}</span>`;
        if (k === 'woclTz' && r.woclTzAuto) return `${esc(v)} <span class="auto-tag" title="Automatic: CET in winter, CEST in summer">auto</span>`;
        if (k === 'depType' && r.depFromNext) return `<span title="Taken from leg 1 of the next duty">${esc(v)}</span>`;
        return esc(v);
    }
  }
  const label = k => k === 'tzDiffRow' ? 'Winter time difference' : COL[k].label;
  const letter = k => k === 'tzDiffRow' ? '' : `<span class="xl">${COL[k].x}</span>`;

  /* ---------- rendering ---------- */
  const $ = sel => document.querySelector(sel);
  const opt = (v, cur, text) => `<option value="${esc(v)}"${String(v) === String(cur) ? ' selected' : ''}>${esc(text || v)}</option>`;

  function columnsPanel(i) {
    const groups = [];
    HIDDEN.forEach(c => {
      const name = c.home || c.group;
      let g = groups.find(x => x.name === name);
      if (!g) groups.push(g = { name, cols: [] });
      g.cols.push(c);
    });
    const order = CARD_GROUPS.map(cg => cg[0]);
    groups.sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name));
    return `
      <section class="cols-panel" aria-labelledby="cols-title-${i}">
        <div class="columns-head">
          <h3 id="cols-title-${i}">Extra columns</h3>
          <p>Ticked columns appear in their group in the day reports and the chain table.</p>
          <div class="columns-quick">
            <button type="button" class="link-btn" data-act="cols-all" id="btn-cols-all-${i}">Show all</button>
            <button type="button" class="link-btn" data-act="cols-none" id="btn-cols-none-${i}">Hide all</button>
          </div>
        </div>
        <div class="columns-groups">${groups.map(g => `
      <div class="col-group" role="group" aria-label="${esc(g.name)}">
        <span class="col-group-name">${esc(g.name)}</span>
        ${g.cols.map(c => `
          <label class="chip"><input type="checkbox" id="col-${c.k}-${i}" data-col="${c.k}"${shown.has(c.k) ? ' checked' : ''}>
            <span>${esc(c.label)} <span class="xl">${c.x}</span></span></label>`).join('')}
      </div>`).join('')}</div>
      </section>`;
  }

  function renderSettings() {
    const e = state.est;
    $('#est-speed').value = e.speedKt;
    $('#est-allow').value = hm(e.allowance);
    $('#est-turn').value = hm(e.turnaround);
  }

  function legsTable(i, d) {
    const n = d.legs.length;
    const cols = d.legs.map((l, j) => ({ l, j }));
    const td = (j, l, inner, cls = '') => `<td class="leg-cell ${cls}" data-type="${esc(l.type)}">${inner}</td>`;
    const timeInput = (j, l, f, lab) => {
      const bad = Number.isNaN(R.parseHM(l[f]));
      return `<span class="tz-hint" data-out="tzh-${i}-${j}-${f}"></span><input class="field time${bad ? ' invalid' : ''}" id="d${i}-l${j}-${f}" data-day="${i}" data-leg="${j}" data-field="${f}" value="${esc(l[f])}" inputmode="numeric" maxlength="5" autocomplete="off" aria-label="Leg ${j + 1} ${lab} UTC">`;
    };
    const codeInput = (j, l, f, lab) => `
      <input class="field code" id="d${i}-l${j}-${f}" data-day="${i}" data-leg="${j}" data-field="${f}" value="${esc(l[f])}" placeholder="ICAO" maxlength="4" autocomplete="off" spellcheck="false" aria-label="Leg ${j + 1} ${lab}">
      <span class="apt-name" data-out="apt-${i}-${j}-${f}"></span>`;
    return `
      <div class="legs-wrap">
        <table class="legs">
          <tbody><tr class="head-row">
            <th scope="col" class="rowhead"><span class="legs-hint">UTC</span></th>
            ${cols.map(({ l, j }) => `<th scope="col" class="leg-head" id="lh-${i}-${j}" data-type="${esc(l.type)}">
              <div class="leg-head-in"><span>Leg ${j + 1}</span>
              ${n > 1 ? `<button type="button" class="icon-btn" data-act="del-leg" data-day="${i}" data-leg="${j}" aria-label="Remove leg ${j + 1}" title="Remove leg">×</button>` : ''}</div>
              <div class="leg-route" data-out="lroute-${i}-${j}"></div></th>`).join('')}
            <td class="add-col" rowspan="9"><button type="button" class="add-leg" data-act="add-leg" data-day="${i}"><span aria-hidden="true">+</span> Add leg</button></td>
          </tr>
            <tr><th scope="row">Type</th>${cols.map(({ l, j }) => td(j, l, `
              <select class="field type-sel" id="d${i}-l${j}-type" data-day="${i}" data-leg="${j}" data-field="type" aria-label="Leg ${j + 1} type">
              ${R.DEP_TYPES.map(t => opt(t, l.type)).join('')}</select>`)).join('')}</tr>
            <tr><th scope="row">From</th>${cols.map(({ l, j }) => td(j, l, codeInput(j, l, 'from', 'from'))).join('')}</tr>
            <tr><th scope="row">To</th>${cols.map(({ l, j }) => td(j, l, codeInput(j, l, 'to', 'to'))).join('')}</tr>
            <tr class="sep"><th scope="row">Off-block</th>${cols.map(({ l, j }) => td(j, l, timeInput(j, l, 'off', 'off-block'))).join('')}</tr>
            <tr><th scope="row">On-block</th>${cols.map(({ l, j }) => td(j, l, timeInput(j, l, 'on', 'on-block'))).join('')}</tr>
            <tr class="sep out"><th scope="row">Block</th>${cols.map(({ l, j }) => td(j, l, `<span data-out="block-${i}-${j}"></span>`, 'num strong')).join('')}</tr>
            <tr class="out"><th scope="row">Distance</th>${cols.map(({ l, j }) => td(j, l, `<span data-out="dist-${i}-${j}"></span>`, 'num')).join('')}</tr>
            <tr><th scope="row">Report / turn</th>${cols.map(({ l, j }) => td(j, l, j === 0
              ? `<span class="report-cell" data-out="ground-${i}-0"></span>`
              : `<input class="field time turn${Number.isNaN(R.parseHM(l.turn)) ? ' invalid' : ''}" id="d${i}-l${j}-turn" data-day="${i}" data-leg="${j}" data-field="turn" value="${esc(l.turn || '')}" inputmode="numeric" maxlength="5" autocomplete="off" aria-label="Leg ${j + 1} turnaround before off-block" title="Turnaround before this leg. Blank = standard turnaround.">`)).join('')}</tr>
          </tbody>
        </table>
      </div>`;
  }

  // Split duty inputs: where the break is, the 2nd check-in, and how that check-in behaves
  function splitInputs(i, d) {
    if (d.legs.length < 2) return `<p class="split-need">Split duty needs two legs or more. <button type="button" class="link-btn" data-act="add-leg" data-day="${i}">Add a leg</button></p>`;
    const k = Math.min(d.legs.length - 2, Math.max(0, +d.breakAfter || 0));
    const code = j => (d.legs[j].to || '').toUpperCase();
    return `
      <div class="split-inputs" role="group" aria-label="Split duty">
        <label class="inp"><span>Break after</span>
          <select class="field w-sel" id="d${i}-brk" data-day="${i}" data-field="breakAfter">
            ${d.legs.slice(0, -1).map((l, j) => opt(j, k, `Leg ${j + 1}${code(j) ? ' · ' + code(j) : ''}`)).join('')}
          </select></label>
        <label class="inp"><span>2nd check-in <span class="lock-tag" data-out="ci2lock-${i}"></span></span>
          <input class="field w-time" id="d${i}-ci2" data-day="${i}" data-field="ci2" value="${esc(d.ci2 || '')}" inputmode="numeric" maxlength="5" autocomplete="off"><span class="tz-hint" data-out="tzh-${i}-ci2"></span></label>
        <div class="inp"><span>2nd check-in is</span>
          <span class="seg ci2-mode" role="group" aria-label="2nd check-in behaviour (all days)">
            <button type="button" data-ci2mode="locked" id="ci2m-locked-${i}" aria-pressed="${state.ci2Mode === 'locked'}" title="2nd check-in = off-block of the leg after the break − 0:30 (every leg type). Moving the leg moves the check-in.">Locked</button><button type="button" data-ci2mode="typed" id="ci2m-typed-${i}" aria-pressed="${state.ci2Mode === 'typed'}" title="2nd check-in is its own time, as in the Excel. Moving the leg leaves it where it is.">Typed</button>
          </span></div>
      </div>`;
  }

  // +5:30, -4, +0
  const offTxt = h => { const m = Math.round(Math.abs(h) * 60); return (h < 0 ? '−' : '+') + Math.floor(m / 60) + (m % 60 ? ':' + String(m % 60).padStart(2, '0') : ''); };
  function dayCard(i, d, isLast) {
    const nextVal = isLast ? d.nextCi : state.days[i + 1].ci;
    return `
      <article class="day${d.collapsed ? ' collapsed' : ''}" id="day-${i}">
        <header class="day-head">
          <div class="day-id">
            <h2 class="day-no">Day ${i + 1}</h2>
            <input type="date" class="date-input" id="d${i}-date" data-day="${i}" data-field="date" value="${esc(d.date)}" aria-label="Day ${i + 1} date">
          </div>
          <div class="route" data-out="route-${i}"></div>
          <div class="day-state" data-out="head-${i}"></div>
          <div class="day-actions">
          <button type="button" class="btn ghost paste-btn" data-act="read-day" data-day="${i}" title="Read this day's flights from a screenshot (or click in this day and press Ctrl+V)">Paste screenshot</button>
          <button type="button" class="btn ghost move-btn" data-act="move-day" data-day="${i}" aria-haspopup="menu" title="Swap this duty with the day before or after, or put a new blank day here">Move ▾</button>
          <button type="button" class="icon-btn collapse-btn" data-act="toggle-day" data-day="${i}" id="tog-${i}" aria-expanded="${d.collapsed ? 'false' : 'true'}" aria-controls="day-body-${i}" title="${d.collapsed ? 'Show' : 'Minimise'} Day ${i + 1}">
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </button>
          <button type="button" class="icon-btn" data-act="del-day" data-day="${i}" aria-label="Remove day ${i + 1}" title="Remove day"${state.days.length < 2 ? ' hidden' : ''}>×</button>
          </div>
        </header>
        <div class="day-summary" data-out="summary-${i}"></div>
        <div class="day-body" id="day-body-${i}">

        <div class="duty-inputs">
          <label class="inp"><span>Check-in <span class="xl">B</span> <span class="lock-tag" data-out="cilock-${i}"></span></span>
            <input class="field w-time" id="d${i}-ci" data-day="${i}" data-field="ci" value="${esc(d.ci)}" inputmode="numeric" maxlength="5" autocomplete="off"><span class="tz-hint" data-out="tzh-${i}-ci"></span></label>
          <div class="co-box">
            <label class="inp"><span>Check-out <span class="xl">P</span> <span class="lock-tag" data-out="colate-${i}"></span></span>
              <input class="field w-time" id="d${i}-co" data-day="${i}" data-field="checkout" value="${esc(d.checkout || '')}" inputmode="numeric" maxlength="5" autocomplete="off" title="Blank = normal check-out. Type a later time for a late check-out."><span class="tz-hint" data-out="tzh-${i}-co"></span></label>
            <label class="switch co-ops" id="d${i}-coops-wrap" hidden title="Late check-out for a mandatory operational need: the rest, with the full 2:00 CP rest, runs from the late check-out. Otherwise the late check-out is taken off the CP rest.">
              <input type="checkbox" id="d${i}-coops" data-day="${i}" data-field="checkoutMandatory"${d.checkoutMandatory ? ' checked' : ''}> Operational need</label>
          </div>
          <label class="inp"><span>Scheduled check-in, next duty <span class="xl">AD</span></span>
            <input class="field w-time" id="d${i}-nextci" data-day="${i}" data-field="nextCi" value="${esc(nextVal)}" inputmode="numeric" maxlength="5" autocomplete="off"${isLast ? ' placeholder="HH:MM"' : ''}></label>
          ${isLast ? `<label class="inp"><span>Next departure type <span class="xl">AA</span></span>
            <select class="field w-sel" id="d${i}-nexttype" data-day="${i}" data-field="nextType">${R.DEP_TYPES.map(t => opt(t, d.nextType)).join('')}</select></label>` : ''}
          <label class="inp"><span>WOCL TZ <span class="xl">G</span></span>
            <select class="field w-zone" id="d${i}-wocltz" data-day="${i}" data-field="woclTz" title="Auto uses CET in winter and CEST in summer, from the duty's date">${opt('AUTO', d.woclTz || 'AUTO', 'Auto (CET / CEST)')}${R.TZ_ZONES.map(z => opt(z.zone, d.woclTz, `${z.zone} (UTC${offTxt(z.offset)}) ${z.note}`)).join('')}</select></label>
          <div class="wocl-acclim-compact">
            <label class="switch wocl-acclim-check"><input type="checkbox" id="d${i}-acclim" data-day="${i}" data-field="woclAcclimatized"${d.woclAcclimatized ? ' checked' : ''}> Acclimatized</label>
            <span class="wocl-info" tabindex="0" aria-label="WOCL regulation information">i
              <span class="wocl-tooltip" role="tooltip"><span class="wocl-reg-text">“The Window of Circadian Low (WOCL) is the period between 02.00 and 05.59. Within a band of three time zones the WOCL refers to home base time. Beyond these three time zones the WOCL refers to home base time for the first 48 hours after departure from home base time zone, and to local time thereafter.”</span><small class="wocl-short-note">Band of three time zones (+-1)</small></span>
            </span>
          </div>
          <label class="inp"><span>Max TZ crossed <span class="xl">AF</span></span>
            <input class="field w-num" id="d${i}-maxtz" data-day="${i}" data-field="maxTz" value="${esc(d.maxTz)}" inputmode="decimal" maxlength="4" autocomplete="off" placeholder="-"></label>
          <div class="switches">
            <label class="switch"><input type="checkbox" id="d${i}-hb" data-day="${i}" data-field="hb"${d.hb ? ' checked' : ''}> Rest at homebase <span class="xl">H</span></label>
          </div>
          <label class="inp"><span>Sectors <span class="xl">D</span></span>
            <input class="field w-num" id="d${i}-sectors" data-day="${i}" data-field="sectors" value="${esc(d.sectors || '')}" inputmode="numeric" maxlength="2" autocomplete="off" title="Blank = legs without Positioning. Type a number to count more (or fewer) sectors for the sector deduction."></label>
          <label class="inp"><span>Duty type <span class="xl">I</span></span>
            <select class="field w-sel" id="d${i}-dtype" data-day="${i}" data-field="dutyType">
              ${opt('std', d.dutyType, 'Standard')}${opt('ext', d.dutyType, 'Extension')}${opt('split', d.dutyType, 'Split duty')}
            </select></label>
          ${d.dutyType === 'ext' ? `<label class="inp"><span>Rest after extension</span>
            <select class="field w-sel" id="d${i}-extrest" data-day="${i}" data-field="extRest" title="+2:00 when the crew had full company-policy rest before this duty, otherwise +4:00">
              ${opt('', d.extRest || '', 'Auto (from the rest before)')}${opt('2', d.extRest, '+2:00 (full CP rest before)')}${opt('4', d.extRest, '+4:00')}
            </select><span class="tz-hint" data-out="extrest-${i}"></span></label>` : ''}
          ${d.dutyType === 'split' ? splitInputs(i, d) : ''}
        </div>

        ${legsTable(i, d)}

        <div class="calc" data-out="calc-${i}"></div>
        <ul class="notes" data-out="notes-${i}"></ul>
        ${columnsPanel(i)}
        </div>
      </article>
      ${isLast ? '' : `<div class="rest-link" data-out="rest-${i}"></div>`}`;
  }

  // Minimise / show a day card (the header and a one-line summary stay visible)
  function setCollapsed(i, on) {
    const d = state.days[i];
    if (!d) return;
    d.collapsed = !!on;
    const card = byId(`day-${i}`), btn = byId(`tog-${i}`);
    if (card) card.classList.toggle('collapsed', d.collapsed);
    if (btn) { btn.setAttribute('aria-expanded', String(!d.collapsed)); btn.title = `${d.collapsed ? 'Show' : 'Minimise'} Day ${i + 1}`; }
    save();
  }
  function summaryLineHTML(r) {
    if (!r.complete) return '<span class="muted">Incomplete</span>';
    const L = r.lob && r.lob.binding;
    const pill = (v) => `<span class="buf ${v < 0 ? 'tone-bad' : v < R.REF.Watch_Threshold ? 'tone-watch' : 'tone-ok'}">${signed(v)}</span>`;
    return `
      <span><small>CI</small>${clock(r.ci, r.dateAbs, r, firstDep(r))}</span>
      <span><small>On block</small>${clock(r.on, r.dateAbs, r, lastArr(r))}</span>
      <span><small>FDP</small>${dur(r.fdp)} / ${dur(r.maxFdp)} ${pill(r.margin)}</span>
      ${r.splitValid ? `<span><small>${esc(r.breakType)} ${dur(r.gap)} · DP</small>${dur(r.duty)} / ${dur(r.maxDp)} ${pill(r.dpMargin)}</span>` : ''}
      ${r.buffer != null ? `<span><small>Rest buffer</small>${pill(r.buffer)}</span>` : ''}
      ${L && L.t != null && !L.open ? `<span><small>Latest OB</small>${clock(L.t, r.dateAbs, r, lastArr(r))} <span class="lob-by">${esc(r.lob.by)}</span></span>` : ''}`;
  }

  function renderChain() {
    const n = state.days.length;
    picked.clear();   // days or legs may have changed: start a fresh selection
    const pb = byId('pick-bar'); if (pb) pb.remove();
    forgetOuts();
    $('#chain').innerHTML = state.days.map((d, i) => dayCard(i, d, i === n - 1)).join('') +
      `<div class="chain-end"><button type="button" class="btn ghost" data-act="add-day" id="btn-add-day-end">+ Add duty day</button></div>`;
    mountReport();
    renderSummary();
    update();
    if (activeDay != null) { const d = byId(`day-${activeDay}`); if (d) d.classList.add('is-active'); }
  }

  // one meter: label, "used / limit", a bar, and its own status pill
  function meterHTML(name, used, limit, pct, tone, pillText, title) {
    return `
      <div class="mtr" title="${esc(title)}">
        <div class="meter ${tone}">
          <div class="meter-label"><span>${name}</span><span><b>${used}</b> / ${limit}</span></div>
          <div class="meter-track"><div class="meter-fill" style="width:${Math.max(0, Math.min(100, pct)).toFixed(1)}%"></div></div>
        </div>
        <span class="pill ${tone}">${esc(pillText)}</span>
      </div>`;
  }
  function headHTML(r) {
    if (!r.complete) return `<span class="pill">Incomplete</span>`;
    // FDP: used against Max FDP
    const fTone = r.fdp > r.maxFdp || r.sectorsOver || r.splitLegsOver ? 'tone-bad' : r.margin < R.REF.Watch_Threshold ? 'tone-watch' : 'tone-ok';
    const fText = r.fdp > r.maxFdp ? 'Exceeds' : r.sectorsOver || r.splitLegsOver ? 'Too many legs' : fTone === 'tone-watch' ? 'Observe' : 'OK';
    let html = meterHTML('FDP', dur(r.fdp), dur(r.maxFdp), r.fdp / r.maxFdp * 100, fTone, fText,
      `FDP ${dur(r.fdp)} of ${dur(r.maxFdp)} Max FDP (${signed(r.margin)})${r.sectorsOver ? ` · ${r.sectors} legs, max ${r.sectorLimit} on this extended FDP` : ''}`);
    // DP (split duty): duty against Max DP
    if (r.splitValid) {
      const dTone = pillTone(r.dpMargin);
      html += meterHTML('DP', dur(r.duty), dur(r.maxDp), r.duty / r.maxDp * 100, dTone, r.dpMargin < 0 ? 'Exceeds' : dTone === 'tone-watch' ? 'Observe' : 'OK',
        `${r.breakType} duty: duty period ${dur(r.duty)} of ${dur(r.maxDp)} Max DP (${signed(r.dpMargin)})`);
    }
    // Rest: available against required (minimum rest + company policy)
    if (r.restError) {
      html += `<div class="mtr"><span class="pill tone-watch" title="${esc(r.restError)}">Rest: set Max TZ</span></div>`;
    } else {
      const need = r.eciApplied != null ? r.eciApplied - r.co : r.restNeed;
      const needTxt = need != null ? dur(need) : '- - -';
      if (r.restAvailable != null) {
        const rTone = pillTone(r.buffer);
        html += meterHTML('Rest', dur(r.restAvailable), needTxt, need ? r.restAvailable / need * 100 : 100, rTone,
          r.buffer < 0 ? 'Short' : rTone === 'tone-watch' ? 'Observe' : 'OK',
          `Rest ${dur(r.restAvailable)} until the next check-in · ${dur(r.restNeed)} minimum${r.ext ? ' (incl. +' + dur(r.extRestAdd) + ' after the extension)' : ''}${cpText(r)} required (${signed(r.buffer)})`);
      } else {
        html += meterHTML('Rest', '- - -', needTxt, 0, '', 'No next duty', `Required rest ${needTxt}. Set the next check-in to check it.`);
      }
    }
    return html;
  }

  // " + 1:20 CP (2:00 − 0:40 late C/O)" — the company-policy rest added to the minimum rest
  const cpText = r => !r.cpFull ? '' : ` + ${dur(r.cp)} CP` + (r.cpCut ? ` (${dur(r.cpFull)} − ${dur(r.cpCut)} late C/O)` : r.coOps ? ' from the late C/O (operational need)' : '');

  const kv = (k, r, extra) => `<div class="kv${extra ? ' extra' : ''}"><dt>${esc(label(k))} ${letter(k)}</dt><dd>${cell(k, r)}</dd></div>`;

  function splitGroupHTML(r) {
    const sp = r.split;
    if (!sp || sp.gap == null) return '';
    const row = (lab, val) => `<div class="kv"><dt>${lab}</dt><dd>${val}</dd></div>`;
    const typeVal = r.splitValid
      ? `<span class="pill tone-ok">${esc(r.breakType)}</span>`
      : `<span class="pill tone-bad">Too short</span> <span class="muted">standard duty</span>`;
    return `<section class="calc-group split-group"><h3>Split duty</h3><dl>
      ${row('Type', typeVal)}
      ${row('Break <span class="muted">CO to 2nd CI</span>', `<span class="${r.splitValid ? '' : 'tone-bad'}">${dur(sp.gap)}</span> <span class="muted">${vt(sp.co1, r, arrApt(r, sp.k))}–${vt(sp.ci2, r, arrApt(r, sp.k))}</span>`)}
      ${row('On-block to off-block', dur(sp.ground))}
      ${r.legsAfterBreak != null ? row('Legs after the break', `<span class="${r.splitLegsOver ? 'tone-bad' : ''}">${r.legsAfterBreak}</span> <span class="muted">max ${R.REF.Split_MaxLegsAfter}</span>`) : ''}
      ${row('2nd check-in', clock(sp.ci2, r.dateAbs, r, arrApt(r, sp.k)))}
      ${r.splitValid ? row('1st FDP', dur(r.fdp1)) + row('2nd FDP', dur(r.fdp2)) : ''}
      ${r.splitValid ? row('Max DP', dur(r.maxDp)) + row('DP margin', `<span class="buf ${pillTone(r.dpMargin)}">${signed(r.dpMargin)}</span>`) : ''}
    </dl></section>`;
  }

  function calcHTML(r) {
    if (!r.complete) return '';
    return CARD_GROUPS.map(([name, keys], gi) =>
      `<section class="calc-group"><h3>${esc(name)}</h3><dl>${keys.filter(isVisible).map(k => kv(k, r, COL[k] && COL[k].hidden)).join('')}</dl></section>` +
      (gi === 0 ? splitGroupHTML(r) : '')).join('') + eciHTML(r) + lobHTML(r);
  }

  function restHTML(r, day) {
    if (!r.complete || r.restError || r.schedCi == null) return `<span class="rest-title">Rest</span><span class="muted">Complete both duties to check the rest.</span>`;
    const lastLeg = day.legs[day.legs.length - 1] || {};
    const place = (lastLeg.to || '').toUpperCase();
    const cpUsed = r.eciApplied - r.eciMin;
    const tone = r.buffer < 0 ? 'tone-bad' : r.buffer < R.REF.Watch_Threshold ? 'tone-watch' : 'tone-ok';
    const cpNote = r.cpCut ? ` <span class="muted">(${dur(r.cpFull)} − ${dur(r.cpCut)} late C/O)</span>` : r.coOps ? ' <span class="muted">(from the late C/O, operational need)</span>' : '';
    return `
      <span class="rest-title">Rest${place ? ' at ' + esc(place) : ''}</span>
      <span>Available <span class="rest-val">${dur(r.restAvailable)}</span></span><span class="sep">|</span>
      <span>Required <span class="rest-val">${dur(r.restNeed)}</span>${r.cpFull ? ` + <span class="rest-val">${dur(cpUsed)}</span> CP${cpNote}` : ''}</span><span class="sep">|</span>
      <span>Buffer <span class="rest-val ${tone}">${signed(r.buffer)}</span></span>`;
  }

  function routeHTML(day) {
    const codes = [];
    day.legs.forEach((l, j) => {
      const f = (l.from || '').toUpperCase(), t = (l.to || '').toUpperCase();
      if (j === 0) codes.push(f || '····');
      codes.push(t || '····');
    });
    return codes.length ? codes.map(c => `<b>${esc(c)}</b>`).join(' → ') : '<span>No legs yet</span>';
  }

  // Chain-table cells you can type in: column key -> day field
  const TABLE_INPUTS = { ci: 'ci', on: 'lastOn', sectors: 'sectors', ext: 'dutyType', woclTz: 'woclTz', hb: 'hb', depType: 'nextType', schedCi: 'nextCi' };
  const zoneOptions = cur => opt('AUTO', cur || 'AUTO', 'Auto') + R.TZ_ZONES.map(z => opt(z.zone, cur, `${z.zone} (UTC${offTxt(z.offset)})`)).join('');
  // departure type of the next duty: leg 1 of the next day, or the last day's own "next departure type"
  const nextDepType = i => i < state.days.length - 1 ? ((state.days[i + 1].legs[0] || {}).type || 'PAX') : (state.days[i].nextType || 'PAX');

  function summaryHTML() {
    const cols = COLS.filter(c => isVisible(c.k) && !c.cardOnly);   // WOCL overlap / deduction stay in the day report only
    const groupOf = c => c.group;
    const groups = [];
    cols.forEach(c => {
      const g = groups[groups.length - 1];
      if (g && g.name === groupOf(c)) g.span++; else groups.push({ name: groupOf(c), span: 1, first: c.k });
    });
    const firsts = new Set(groups.map(g => g.first));
    const head = `<thead>
      <tr><th rowspan="2" class="day-cell">Duty</th>${groups.map(g => `<th colspan="${g.span}" class="group-start">${esc(g.name)}</th>`).join('')}</tr>
      <tr>${cols.map(c => `<th class="${c.hidden ? 'extra ' : ''}${firsts.has(c.k) ? 'group-start' : ''}">${esc(c.label)}<span class="xl">${c.x}</span></th>`).join('')}</tr>
    </thead>`;
    const span = cols.length + 1;
    const legsRow = (d, i) => {
      const n = d.legs.length;
      const ti = (j, f, cls, extra) => `<input class="field ${cls}" id="t${i}-l${j}-${f}" data-day="${i}" data-leg="${j}" data-field="${f}" value="${esc(d.legs[j][f] || '')}" autocomplete="off" ${extra}>`;
      return `<tr class="leg-row" data-legs="${i}"${d.tlClosed ? ' hidden' : ''}><td colspan="${span}"><div class="tlegs">
        ${d.legs.map((l, j) => `<div class="tleg" data-type="${esc(l.type)}">
          <span class="tleg-no">Leg ${j + 1}</span>
          <select class="field type-sel" id="t${i}-l${j}-type" data-day="${i}" data-leg="${j}" data-field="type" aria-label="Day ${i + 1} leg ${j + 1} type">${R.DEP_TYPES.map(t => opt(t, l.type)).join('')}</select>
          ${ti(j, 'from', 'code', `placeholder="ICAO" maxlength="4" spellcheck="false" aria-label="Day ${i + 1} leg ${j + 1} from"`)}<span class="tleg-arrow">→</span>${ti(j, 'to', 'code', `placeholder="ICAO" maxlength="4" spellcheck="false" aria-label="Day ${i + 1} leg ${j + 1} to"`)}
          ${ti(j, 'off', 'time', `inputmode="numeric" maxlength="5" aria-label="Day ${i + 1} leg ${j + 1} off-block UTC"`)}<span class="tleg-arrow">–</span>${ti(j, 'on', 'time', `inputmode="numeric" maxlength="5" aria-label="Day ${i + 1} leg ${j + 1} on-block UTC"`)}
          <span class="tleg-blk" data-out="tblk-${i}-${j}"></span>
          ${n > 1 ? `<button type="button" class="icon-btn" data-act="del-leg" data-day="${i}" data-leg="${j}" aria-label="Remove day ${i + 1} leg ${j + 1}" title="Remove leg">×</button>` : ''}
        </div>`).join('')}
        <span class="tlegs-actions">
          <button type="button" class="link-btn" data-act="add-leg" data-day="${i}">+ Add leg</button>
          <button type="button" class="link-btn" data-act="read-day" data-day="${i}" title="Read this day's flights from a screenshot (or click in this day and press Ctrl+V)">Paste screenshot</button>
        </span>
      </div></td></tr>`;
    };
    const body = state.days.map((d, i) => `<tr data-row="${i}" class="${activeDay === i ? 'is-active' : ''}${reportDay === i ? ' is-open' : ''}" title="Click to open Day ${i + 1} in the timeline">
      <td class="day-cell"><button type="button" class="leg-tog" data-act="t-legs" data-day="${i}" aria-expanded="${!d.tlClosed}" title="${d.tlClosed ? 'Show' : 'Hide'} the legs">▸</button>Day ${i + 1}</td>
      ${cols.map(c => {
        const cls = `${c.txt ? 'txt ' : ''}${c.hidden ? 'extra ' : ''}${firsts.has(c.k) ? 'group-start' : ''}`;
        if (c.k === 'ext') {
          // duty type: Standard / Extension / Split duty, the same choice as in the card and the timeline tab
          const dt = d.dutyType || 'std';
          return `<td class="${cls} in-cell"><select class="field tcell tsel dt-${esc(dt)}" id="t${i}-dtype" data-day="${i}" data-field="dutyType" aria-label="Day ${i + 1} duty type">
            ${opt('std', dt, 'Standard')}${opt('ext', dt, 'Extension')}${d.legs.length > 1 || dt === 'split' ? opt('split', dt, 'Split duty') : ''}</select></td>`;
        }
        if (c.k === 'woclTz') {
          return `<td class="${cls} in-cell"><select class="field tcell tsel tz-sel" id="t${i}-wocltz" data-day="${i}" data-field="woclTz" aria-label="Day ${i + 1} WOCL time zone" title="Auto = CET in winter, CEST in summer">${zoneOptions(d.woclTz)}</select></td>`;
        }
        if (c.k === 'hb') {
          return `<td class="${cls} in-cell hb-cell"><input type="checkbox" class="tchk" id="t${i}-hb" data-day="${i}" data-field="hb"${d.hb ? ' checked' : ''} aria-label="Day ${i + 1} rest at homebase" title="Rest at homebase"></td>`;
        }
        if (c.k === 'depType') {
          const nt = nextDepType(i);
          return `<td class="${cls} in-cell"><select class="field tcell tsel" id="t${i}-deptype" data-day="${i}" data-field="nextType" data-type="${esc(nt)}" aria-label="Day ${i + 1} next departure type" title="${i < state.days.length - 1 ? `Leg 1 of Day ${i + 2}` : 'Departure type of the next duty'}">${R.DEP_TYPES.map(t => opt(t, nt)).join('')}</select></td>`;
        }
        if (c.k === 'schedCi') {
          return `<td class="${cls} in-cell"><input class="field tcell" id="t${i}-nextci" data-day="${i}" data-field="nextCi" inputmode="numeric" maxlength="5" autocomplete="off" placeholder="HH:MM" aria-label="Day ${i + 1} scheduled check-in of the next duty" title="${i < state.days.length - 1 ? `Check-in of Day ${i + 2}` : 'Scheduled check-in of the next duty'}"></td>`;
        }
        if (TABLE_INPUTS[c.k]) {
          const sec = c.k === 'sectors';
          return `<td class="${cls} in-cell"><input class="field tcell${sec ? ' w-sec' : ''}" id="t${i}-${c.k}" data-day="${i}" data-field="${TABLE_INPUTS[c.k]}" inputmode="numeric" maxlength="${sec ? 2 : 5}" autocomplete="off" aria-label="Day ${i + 1} ${esc(c.label)}"></td>`;
        }
        return `<td class="${cls}" data-out="sum-${i}-${c.k}"></td>`;
      }).join('')}
    </tr>${legsRow(d, i)}`).join('');
    return head + `<tbody>${body}</tbody>`;
  }
  function renderSummary() { forgetOuts(); $('#summary-table').innerHTML = summaryHTML(); }
  // Put a stored value into an input, unless that input is being typed in
  const syncVal = (el, v) => { const s = v == null ? '' : String(v); if (el && document.activeElement !== el && el.value !== s) el.value = s; };



  /* ---------- chain timeline: every duty on one UTC time line, with drag handles ---------- */
  const TL_SCALES = [12, 15, 18, 24, 36, 54, 80];   // pixels per hour
  let tlScale = 36;
  let drag = null;        // { kind: 'ci' | 'on', i, j, x0, abs0, range }
  let tlFocus = null;     // id of the handle to keep focused after a redraw
  let tlRedrawing = false;
  let lastResults = [];
  const TYPE_CLASS = t => 't-' + String(t || 'PAX').toLowerCase();
  const legCodes = l => `${(l.from || '····').toUpperCase()}–${(l.to || '····').toUpperCase()}`;
  const dayNames = new Map();   // formatting dates is slow, so each day is formatted once
  const fmtDay = abs => {
    const d = Math.floor(abs / R.DAY);
    if (!dayNames.has(d)) dayNames.set(d, new Date(d * R.DAY * 60000).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).replace(',', ''));
    return dayNames.get(d);
  };

  // WOCL windows (02:00-06:00 homebase local) as UTC ranges overlapping [a, b]
  function woclRanges(offsetHours, a, b) {
    const out = [], off = (offsetHours || 0) * 60;
    for (let d = Math.floor(a / R.DAY) - 1; d <= Math.floor(b / R.DAY) + 1; d++) {
      const s0 = d * R.DAY + R.REF.WOCL_Start - off, e0 = d * R.DAY + R.REF.WOCL_End - off;
      if (e0 > a && s0 < b) out.push([Math.max(s0, a), Math.min(e0, b)]);
    }
    return out;
  }

  function chainRange(results) {
    let a = Infinity, b = -Infinity;
    const ppm = tlScale / 60;
    results.forEach(r => {
      if (!r.complete) return;
      a = Math.min(a, r.ci); b = Math.max(b, r.co, fdpLimit(r), r.splitValid ? r.ci + r.maxDp : -Infinity);
      // room for the earliest check-in line and its label (drawn to the left of it)
      const E = r.eci && r.eci.binding;
      if (E && E.t != null && !E.open && r.eci.by !== 'Rest') a = Math.min(a, E.t - 170 / ppm);
    });
    return Number.isFinite(a) ? [Math.floor((a - 60) / 60) * 60, Math.ceil((b + 60) / 60) * 60] : null;
  }

  // Live readout next to whatever is being dragged
  function dragBubbleHTML(r, i, X) {
    const names = { ci: 'Check-in', ci2: '2nd check-in', co: 'Check-out', off: 'Off-block', on: 'On-block', leg: `Leg ${drag.j + 1}`, duty: `Day ${i + 1}`, multi: `${drag.base && drag.base.length} legs` };
    const at = drag.kind === 'duty' ? r.ci : drag.kind === 'leg' ? r.legTimes[drag.j].off : drag.cur;
    const atApt = drag.kind === 'on' ? arrApt(r, drag.j) : drag.kind === 'ci2' ? arrApt(r, drag.j - 1) : drag.kind === 'ci' || drag.kind === 'duty' ? firstDep(r) : depApt(r, drag.j);
    const prev = lastResults[i - 1];
    const mTone = r.margin < 0 ? 'bad' : r.margin < R.REF.Watch_Threshold ? 'watch' : '';
    let lines = `<div class="bb-main"><b>${names[drag.kind]}</b><span class="t">${vtz(at, r, atApt)}</span>${viewTz !== 'utc' ? `<span class="bb-utc">${hm(at)} UTC</span>` : ''}<em>${drag.delta ? signed(drag.delta) : '±0:00'}</em>${drag.snap ? `<i class="bb-snap">⟂ ${esc(drag.snap.label)}</i>` : ''}${drag.blocked ? `<i class="bb-stop">⛔ ${esc(drag.blocked)}</i>` : ''}${drag.fine ? '<i class="bb-snap">1 min</i>' : ''}</div>`;
    lines += `<div class="bb-sub"><span>FDP <b>${dur(r.fdp)}</b> / ${dur(r.maxFdp)}</span><span class="${mTone}">${signed(r.margin)}</span></div>`;
    if (r.split && r.split.gap != null) {
      lines += r.splitValid
        ? `<div class="bb-sub"><span>${esc(r.breakType)} ${dur(r.gap)} · DP <b>${dur(r.duty)}</b> / ${dur(r.maxDp)}</span><span class="${r.dpMargin < 0 ? 'bad' : r.dpMargin < R.REF.Watch_Threshold ? 'watch' : ''}">${signed(r.dpMargin)}</span></div>`
        : `<div class="bb-sub"><span>Break ${dur(r.split.gap)}</span><span class="bad">too short</span></div>`;
    }
    if (prev && prev.buffer != null && (drag.kind === 'ci' || drag.kind === 'duty' || (drag.j === 0 && drag.kind !== 'on'))) {
      lines += `<div class="bb-sub"><span>Rest buffer</span><span class="${prev.buffer < 0 ? 'bad' : prev.buffer < R.REF.Watch_Threshold ? 'watch' : ''}">${signed(prev.buffer)}</span></div>`;
    } else if (r.buffer != null) {
      lines += `<div class="bb-sub"><span>Rest buffer</span><span class="${r.buffer < 0 ? 'bad' : r.buffer < R.REF.Watch_Threshold ? 'watch' : ''}">${signed(r.buffer)}</span></div>`;
    }
    const snapLine = drag.snap ? `<div class="ct-snapline${drag.snap.strong ? ' strong' : ''}${drag.snapNew ? ' pulse' : ''}" style="left:${X(drag.snap.t)}px"></div>` : '';
    // all magnetic targets for this handle, so you can see where to aim
    const marks = dragOpts.magnet ? snapTargets(drag.kind, i, drag.j)
      .filter(tg => !drag.snap || tg.t !== drag.snap.t)
      .map(tg => `<div class="ct-target" style="left:${X(tg.t)}px"><span>${esc(tg.label)} ${vt(tg.t, r, atApt)}</span></div>`).join('') : '';
    return marks + snapLine + `<div class="ct-bubble" style="left:${X(drag.kind === 'duty' ? r.ci : drag.kind === 'leg' ? r.legTimes[drag.j].off : drag.cur)}px">${lines}</div>`;
  }

  function chainTimelineHTML(results) {
    const range = (drag && drag.range) || chainRange(results);
    if (!range) return '<p class="ct-empty">Enter the legs to see the chain timeline.</p>';
    const ppm = tlScale / 60;
    const start = range[0];
    tlStart = start;
    // leave room on the right for the last day's tab and FDP label
    let end = range[1];
    results.forEach(r => { if (r.complete) end = Math.max(end, r.ci + 400 / ppm, fdpLimit(r) + 100 / ppm, r.splitValid ? r.ci + r.maxDp + 100 / ppm : -Infinity); });
    tlEnd = end;
    const X = t => ((t - start) * ppm).toFixed(1);
    const W = (a, b) => Math.max(0, (b - a) * ppm).toFixed(1);
    const step = tlScale >= 48 ? 60 : tlScale >= 30 ? 120 : 180;
    const clear = 100 / ppm;
    const toneOf = (v, warnBelow) => v < 0 ? 'bad' : v < warnBelow ? 'watch' : '';
    let html = '';
    const first = results.find(r => r.complete);
    const axisOff = viewTz === 'home' ? homeOffset(first) : 0;
    const axisZone = viewTz === 'home' ? (first.woclTz || 'HB') : 'UTC';
    for (let lt = Math.ceil((start + axisOff) / 60) * 60; lt - axisOff <= end; lt += 60) {
      const t = lt - axisOff;
      const mid = R.mod(lt) === 0;
      html += `<i class="ct-grid${mid ? ' mid' : ''}" style="left:${X(t)}px"></i>`;
      const nearDate = R.mod(lt) < clear || t - start < clear;
      if (!mid && R.mod(lt) % step === 0 && !nearDate) html += `<span class="ct-hour" style="left:${X(t)}px">${hm(lt)}</span>`;
    }
    html += `<span class="ct-axis-zone" title="${viewTz === 'local' ? 'The time line is in UTC; labels on the flights show airport local time' : 'Time line in ' + esc(axisZone)}">${esc(axisZone)}</span>`;
    woclRanges(first.utcOffset, start, end).forEach(([a, b]) => { html += `<div class="ct-wocl" style="left:${X(a)}px;width:${W(a, b)}px"><span>WOCL</span></div>`; });

    const handle = (kind, i, j, abs, label) => {
      const id = kind === 'ci' ? `h-ci-${i}` : kind === 'ci2' ? `h-ci2-${i}` : kind === 'co' ? `h-co-${i}` : `h-${kind}-${i}-${j}`;
      const hr = results[i];
      const hApt = kind === 'on' ? arrApt(hr, j) : kind === 'ci2' ? arrApt(hr, j - 1) : kind === 'ci' ? firstDep(hr) : depApt(hr, j);
      return `<button type="button" class="ct-h ct-h-${kind}${drag && drag.id === id ? ' dragging' : ''}" id="${id}" data-drag="${kind}" data-day="${i}"${kind === 'ci' ? '' : ` data-leg="${j}"`} style="left:${X(abs)}px" aria-label="${label} ${hm(abs)} UTC. Drag, or use the arrow keys to move it 5 minutes."><span>${vtz(abs, hr, hApt)}</span></button>`;
    };

    // one group per duty; the rest before a duty belongs to that duty's group
    const groups = results.map(() => '');
    results.forEach((r, i) => {
      if (!r.complete) return;
      const day = state.days[i], lt = r.legTimes;
      const limit = fdpLimit(r);
      const mTone = toneOf(r.margin, R.REF.Watch_Threshold);
      let g = '';
      g += `<div class="ct-block" style="left:${X(r.ci)}px;width:${W(r.ci, r.co)}px"></div>`;
      const Lt = lobPick(r);
      const lobChip = !Lt ? '' : Lt.none && Lt.t == null
        ? `<span class="ct-tab-lob bad" title="Even the earliest on-block breaks the ${esc(Lt.by)} limit"><small>Latest OB</small><b>none</b><i>${esc(Lt.by)}</i></span>`
        : '';   // with a time, Latest OB is a label on the green line itself
      g += `
        <div class="ct-tab" data-day="${i}" style="left:${X(r.ci)}px" title="${dragOpts.duty ? 'Drag the tab to move the whole duty' : ''}">
          <a class="ct-tab-day" href="#day-${i}">Day ${i + 1}</a>
          <span class="ct-tab-status ${statusTone(r.status)}" title="${esc(r.status)}"><small>Status</small><i></i><em>${esc(r.status)}</em></span>
          <select class="ct-type-sel dt-${esc(day.dutyType || 'std')}" id="tdt-${i}" data-day="${i}" data-field="dutyType" aria-label="Day ${i + 1} duty type" title="Duty type">
            ${opt('std', day.dutyType || 'std', 'Standard')}${opt('ext', day.dutyType, 'Extension')}${day.legs.length > 1 || day.dutyType === 'split' ? opt('split', day.dutyType, 'Split duty') : ''}
          </select>
          <span class="ct-wocl-controls" title="WOCL settings for Day ${i + 1}">
            <select class="ct-wocl-zone" id="twz-${i}" data-day="${i}" data-field="woclTz" aria-label="Day ${i + 1} WOCL time zone" title="WOCL time zone">
              ${opt('AUTO', day.woclTz || 'AUTO', 'WOCL Auto')}${R.TZ_ZONES.map(z => opt(z.zone, day.woclTz, z.zone)).join('')}
            </select>
            <label class="ct-wocl-acclim" title="Acclimatized: use local time for WOCL according to the supplied rule"><input type="checkbox" data-day="${i}" data-field="woclAcclimatized"${day.woclAcclimatized ? ' checked' : ''}><span>Acclim.</span></label>
          </span>
          ${r.sectorsManual ? `<span class="ct-tab-sect" title="Sectors typed: ${r.sectors} (${r.sectorsAuto} counted from the legs, Positioning not counted). Clear it in the card or the chain table to count the legs again.">${r.sectors} sect</span>` : ''}
          ${r.split && r.split.gap != null ? `<span class="ct-tab-split${r.splitValid ? '' : ' bad'}" title="${r.splitValid ? `${esc(r.breakType)} duty: break ${dur(r.gap)}, Max DP ${dur(r.maxDp)}` : 'Break too short: calculated as a standard duty'}">${r.splitValid ? esc(r.breakType) : 'Too short'} <b>${dur(r.split.gap)}</b></span>` : ''}
          ${lobChip}
          ${r.ciExtra ? `<span class="ct-tab-extra" title="Extra report ${signed(r.ciExtra)} on top of the standard ${dur(R.depOffset(day.legs[0].type))}. The check-in moves with the departure. Right-click the tab to change it.">${signed(r.ciExtra)} rep</span>` : ''}
        </div>`;
      g += handle('ci', i, 0, r.ci, `Day ${i + 1} check-in`);
      const ciWhy = r.ciExtra ? ` (standard ${dur(R.depOffset(day.legs[0].type))} + extra ${dur(r.ciExtra)}, moves with the departure)` : r.ciCustom ? ' (custom: the departure stays where it is)' : r.ciLocked ? ` (locked to leg 1: off-block − ${dur(R.depOffset(day.legs[0].type))})` : '';
      g += `<button type="button" class="ct-seg ct-report" data-rep-edit="ci" data-day="${i}" style="left:${X(r.ci)}px;width:${W(r.ci, lt[0].off)}px" title="Check-in ${vtz(r.ci, r, firstDep(r))} · report ${dur(lt[0].off - r.ci)}${ciWhy}. Click to change the check-in." aria-label="Day ${i + 1} check-in ${hm(r.ci)} UTC: click to change"></button>`;
      const sp = r.split && r.split.ci2 != null ? r.split : null;
      lt.forEach((t, j) => {
        const l = day.legs[j];
        if (sp && j === sp.k + 1) {
          // the break between the two parts, the 2nd report, and the 2nd check-in knob
          const ok = r.splitValid;
          g += `<div class="ct-break${ok ? '' : ' bad'}" style="left:${X(sp.ob1)}px;width:${W(sp.ob1, sp.ci2)}px" title="${ok ? esc(r.breakType) : 'Break too short'} ${dur(sp.gap)} (check-out to 2nd check-in; on-block to off-block ${dur(sp.ground)})">${(sp.ci2 - sp.ob1) * ppm < 96 ? '' : `<span class="ct-chip"><small>${ok ? esc(r.breakType) : 'Break'}</small><b>${dur(sp.gap)}</b><em>${ok ? 'DP ' + dur(r.maxDp) : 'too short'}</em></span>`}</div>`;
          g += `<button type="button" class="ct-seg ct-report" data-rep-edit="ci2" data-day="${i}" style="left:${X(sp.ci2)}px;width:${W(sp.ci2, t.off)}px" title="2nd report ${dur(t.off - sp.ci2)} · 2nd check-in ${vtz(sp.ci2, r, t.from)}. Click to change it." aria-label="Day ${i + 1} 2nd check-in: click to change"></button>`;
          g += handle('ci2', i, j, sp.ci2, `Day ${i + 1} 2nd check-in`);
        } else if (j > 0 && t.ground != null) {
          g += `<div class="ct-turn ${t.ground < 0 ? 'bad' : ''}" style="left:${X(lt[j - 1].on)}px;width:${W(lt[j - 1].on, t.off)}px" title="Turnaround ${dur(t.ground)}"></div>`;
        }
        g += `<button type="button" class="ct-seg ct-leg ${TYPE_CLASS(l.type)}${drag && ((drag.kind === 'leg' && drag.i === i && drag.j === j) || (drag.kind === 'multi' && picked.has(pk(i, j)))) ? ' dragging' : ''}${picked.has(pk(i, j)) ? ' is-picked' : ''}${reportDay === i && reportLeg === j ? ' is-sel' : ''}${menuLeg && menuLeg.i === i && menuLeg.j === j ? ' is-menu' : ''}" id="lg-${i}-${j}" data-goto-leg="${j}" data-day="${i}" style="left:${X(t.off)}px;width:${W(t.off, t.on)}px" title="Day ${i + 1} leg ${j + 1} · ${esc(legCodes(l))} · ${vtz(t.off, r, t.from)} – ${vtz(t.on, r, t.to)} · ${dur(t.block)}. Click: type and options · Ctrl/Shift+click: select several legs · double-click: day report."><span class="lg-r">${esc(legCodes(l))}</span><span class="lg-t">${vt(t.off, r, t.from)}–${vt(t.on, r, t.to)}</span></button>`;
        if (day.legs.length > 1) g += `<button type="button" class="ct-leg-del" data-act="tl-del-leg" data-day="${i}" data-leg="${j}" style="left:${X(t.on)}px" title="Delete leg ${j + 1}" aria-label="Delete day ${i + 1} leg ${j + 1}">×</button>`;
        g += handle('off', i, j, t.off, `Day ${i + 1} leg ${j + 1} off-block`);
        g += handle('on', i, j, t.on, `Day ${i + 1} leg ${j + 1} on-block`);
      });
      if (r.co > r.on) {
        const coWhy = !r.lateCheckout ? 'normal check-out'
          : r.coOps ? `late +${dur(r.lateCheckout)}, operational need: full CP rest from the late check-out`
          : `late +${dur(r.lateCheckout)}, taken off the CP rest`;
        g += `<button type="button" class="ct-seg ct-co${r.lateCheckout ? ' late' : ''}${r.coOps ? ' ops' : ''}" data-co-edit="1" data-day="${i}" style="left:${X(r.on)}px;width:${W(r.on, r.co)}px" title="Check-out ${vtz(r.co, r, lastArr(r))} (${coWhy}). Click to type or drag the C/O handle."></button>`;
      }
      g += handle('co', i, lt.length - 1, r.co, `Day ${i + 1} check-out`);
      const L = lobPick(r);
      if (L && L.t != null && !L.open) {
        if (L.t > r.on) g += `<div class="ct-room" style="left:${X(r.on)}px;width:${W(r.on, L.t)}px" title="Room to latest on-block (${L.by}): ${dur(L.t - r.on)}"></div>`;
        else if (L.t < r.on) g += `<div class="ct-over" style="left:${X(L.t)}px;width:${W(L.t, r.on)}px" title="Past latest on-block (${L.by}) by ${dur(r.on - L.t)}"></div>`;
        g += `<div class="ct-lob ${L.t < r.on ? 'bad' : ''}" style="left:${X(L.t)}px" title="Latest on-block ${vtz(L.t, r, lastArr(r))} (${esc(L.by)})${L.none ? ': before the last leg departs, so not reachable with these times' : ''}"><span><small>Latest OB</small>${vt(L.t, r, lastArr(r))}<i>${esc(L.by)}</i>${L.none ? '<em>not reachable</em>' : ''}</span></div>`;
      } else if (L && L.none) {
        /* shown in the tab */
      } else if (!L && r.margin > 0) {
        g += `<div class="ct-room" style="left:${X(r.on)}px;width:${W(r.on, limit)}px" title="Room to Max FDP: ${dur(r.margin)}"></div>`;
      } else if (!L && r.margin < 0) {
        g += `<div class="ct-over" style="left:${X(limit)}px;width:${W(limit, r.on)}px" title="Over Max FDP by ${dur(-r.margin)}"></div>`;
      }
      g += `<button type="button" class="ct-add-leg" data-act="tl-add-leg" data-day="${i}" style="left:${X(r.co)}px" title="Add a leg to Day ${i + 1}" aria-label="Add a leg to Day ${i + 1}">+</button>`;
      g += `<button type="button" class="ct-add-leg pre" data-act="tl-add-leg-pre" data-day="${i}" style="left:${X(r.ci)}px" title="Add a leg before leg 1 of Day ${i + 1}" aria-label="Add a leg before the first leg of Day ${i + 1}">+</button>`;
      g += `<div class="ct-limit ${mTone}" style="left:${X(limit)}px"><span class="ct-flag"><small>Max</small>${vt(limit, r, lastArr(r))}</span></div>`;
      if (r.splitValid) {
        const dpEnd = r.ci + r.maxDp;
        g += `<div class="ct-limit ct-dp ${toneOf(r.dpMargin, R.REF.Watch_Threshold)}" style="left:${X(dpEnd)}px" title="Max DP ${dur(r.maxDp)}: the duty has to end (check-out) by ${vtz(dpEnd, r, lastArr(r))}"><span class="ct-flag"><small>Max DP</small>${vt(dpEnd, r, lastArr(r))}</span></div>`;
      }
      const Eb = r.eci && r.eci.binding;
      if (Eb && Eb.t != null && !Eb.open && r.eci.by !== 'Rest') {   // 'Rest' (before) is the Earliest CI chip in the rest before
        g += `<div class="ct-eci${Eb.t > r.ci ? ' bad' : ''}" style="left:${X(Eb.t)}px" title="Earliest check-in ${vtz(Eb.t, r, firstDep(r))} (${esc(r.eci.by)}) with the flights where they are${Eb.none ? ': later than the latest report, so not reachable' : ''}"><span><small>Earliest CI</small>${vt(Eb.t, r, firstDep(r))}<i>${esc(r.eci.by)}</i></span></div>`;
      }
      g += `<div class="ct-fdp ${mTone}" style="left:${X(r.ci)}px;width:${W(r.ci, r.on)}px"><span class="ct-chip"><small>FDP</small><b>${dur(r.fdp)}</b><i>/ ${dur(r.maxFdp)}</i><em>${signed(r.margin)}</em></span></div>`;
      if (drag && drag.i === i) {
        if (dragOpts.ghost && drag.ghost) {
          const gh = drag.ghost;
          g = gh.legs.map(t => `<div class="ct-ghost ${TYPE_CLASS(t.type)}" style="left:${X(t.off)}px;width:${W(t.off, t.on)}px"></div>`).join('') +
            `<div class="ct-ghost-span" style="left:${X(gh.ci)}px;width:${W(gh.ci, gh.co)}px"></div>` + g;
        }
        g += dragBubbleHTML(r, i, X);
      }
      groups[i] += g;

      const next = results[i + 1];
      if (next && next.complete && r.eciApplied != null) {
        const bTone = toneOf(r.buffer, R.REF.Watch_Threshold);
        groups[i + 1] =
          `<div class="ct-rest ${bTone}" style="left:${X(r.co)}px;width:${W(r.co, next.ci)}px" title="Rest ${dur(next.ci - r.co)} available · ${dur(r.restNeed)} minimum${cpText(r)} required"><span class="ct-chip"><small>Rest</small><b>${dur(next.ci - r.co)}</b><i>/ ${dur(r.eciApplied - r.co)}</i><em>${signed(r.buffer)}</em></span></div>` +
          `<div class="ct-minrest ${bTone}" style="left:${X(r.eciApplied)}px" title="Earliest check-in after minimum rest${r.cp ? ' + CP' : ''}: ${vtz(r.eciApplied, r, lastArr(r))}"><span class="ct-chip dashed"><small>Earliest CI</small><b>${vt(r.eciApplied, r, lastArr(r))}</b></span></div>` +
          groups[i + 1];
      }
    });
    html += groups.map((g, i) => g ? `<div class="ct-g${activeDay === i ? ' is-active' : ''}${i === results.length - 1 ? ' last' : ''}${reportDay != null && i > reportDay ? ' after-rp' : ''}${reportDay === i ? ' rp-open' : ''}${justRead.has(i) ? ' just-read' : ''}" data-lane="${i}" data-tone="${results[i].complete ? statusTone(results[i].status).replace('tone-', '') : ''}" style="--lane:${i};--dc:var(--d${(i % 4) + 1})">${g}</div>` : '').join('');
    html += `<div class="ct-cursor" id="ct-cursor" hidden><span></span></div>`;
    return `<div class="ct-canvas" style="width:${Math.round((end - start) * ppm)}px;--lanes:${results.length}">${html}</div>`;
  }

  let tlFitPending = true;   // open zoomed to fit the chain (not below TL_MIN_AUTO)
  let tlFitAll = false;      // the Fit button: the whole chain, however small
  const TL_MIN_AUTO = 36;
  let overviewFrame = 0;
  let tlStart = 0;           // the time at the left edge of the timeline
  let tlEnd = 0;             // ... and at the right edge
  function renderChainTimeline(results) {
    const host = byId('ctl-canvas');
    if (!host) return;
    const range = chainRange(results);
    if (tlFitPending && range && host.parentElement.clientWidth) {
      const done = results.filter(r => r.complete);
      const needEnd = ppm => Math.max(range[1], ...done.map(r => Math.max(r.ci + 400 / ppm, fdpLimit(r) + 100 / ppm, r.splitValid ? r.ci + r.maxDp + 100 / ppm : -Infinity)));
      const fit = TL_SCALES.filter(sc => needEnd(sc / 60) - range[0] <= host.parentElement.clientWidth / (sc / 60));
      const best = fit.length ? fit[fit.length - 1] : TL_SCALES[0];
      // automatic fits keep the flights long enough to read and click (36 px per hour, the rest scrolls);
      // the Fit button shows the whole chain however small
      tlScale = tlFitAll ? best : Math.max(best, TL_MIN_AUTO);
      tlFitPending = false;
      tlFitAll = false;
    }
    // while a check-in is being typed in a tab, leave the drawing alone; it redraws on leaving the box
    const act = document.activeElement;
    if (act && host.contains(act) && act.tagName === 'INPUT') return;
    tlRedrawing = true;
    host.innerHTML = chainTimelineHTML(results);
    if (tlFocus) { const h = byId(tlFocus); if (h) h.focus({ preventScroll: true }); }
    tlRedrawing = false;
    if (!overviewFrame) overviewFrame = requestAnimationFrame(() => { overviewFrame = 0; renderOverview(lastResults); });
  }

  // Write a dragged or nudged time back into the chain (snapped to 5 minutes)
  function applyTime(kind, i, j, abs, exact) {
    if (!exact) abs = Math.round(abs / dragOpts.step) * dragOpts.step;
    const day = state.days[i];
    const t = kind === 'ci' || kind === 'ci2' || kind === 'co' ? null : lastResults[i].legTimes[j];
    const isoOf = a => new Date(Math.floor(a / R.DAY) * R.DAY * 60000).toISOString().slice(0, 10);
    const l0 = day.legs[0];
    if (kind === 'co') {
      const r = lastResults[i];
      const normal = r.coNormal != null ? r.coNormal : r.on;
      // dragged back to (or before) the normal check-out: no late check-out any more
      day.checkout = abs > normal ? hm(abs) : '';
      if (!(abs > normal)) day.checkoutMandatory = false;
    } else if (kind === 'ci2') {
      const res = lastResults[i], sp = res.split;
      if (!sp) return;
      const off = res.legTimes[sp.k + 1].off;
      setCheckIn2(i, hm(Math.min(abs, off)));
    } else if (kind === 'ci' && l0 && R.isLockedType(l0.type)) {
      // locked type: dragging the check-in sets a custom check-in; the departure stays
      setCheckIn(i, hm(Math.min(abs, lastResults[i].legTimes[0].off)));
    } else if (kind === 'ci') {
      day.date = isoOf(abs);
      day.ci = hm(abs);
    } else if (kind === 'off' && j === 0) {
      const onTyped = Number.isFinite(R.parseHM(l0.on));
      const off = onTyped ? Math.min(t.on - 5, abs) : abs;
      const res = lastResults[i];
      if (res.ciCustom) {
        // a custom check-in stays at the time that was typed
        day.date = isoOf(off);
      } else if (R.isLockedType(l0.type) || !Number.isFinite(R.parseHM(day.ci))) { day.date = isoOf(off); day.ci = ''; }
      l0.off = hm(off);
    } else if (kind === 'off') {
      // later legs: dragging the off-block sets that leg's turnaround
      const prevOn = lastResults[i].legTimes[j - 1].on;
      const onTyped = Number.isFinite(R.parseHM(day.legs[j].on));
      const off = Math.max(prevOn, onTyped ? Math.min(t.on - 5, abs) : abs);
      day.legs[j].turn = dur(off - prevOn);
      day.legs[j].off = '';
    } else {
      day.legs[j].on = hm(Math.max(t.off + 5, abs));
    }
    save();
    update();
  }
  const currentAbs = (kind, i, j) => kind === 'ci' ? lastResults[i].ci : kind === 'ci2' ? lastResults[i].split.ci2 : kind === 'co' ? lastResults[i].co : lastResults[i].legTimes[j][kind];

  let activeDay = null;
  // Highlight one day in both places: its lane on the timeline and its card below
  function setActiveDay(i, scrollLane) {
    if (activeDay === i) return;
    activeDay = i;
    document.querySelectorAll('.ct-g').forEach(g => g.classList.toggle('is-active', +g.dataset.lane === i));
    document.querySelectorAll('.day').forEach(d => d.classList.toggle('is-active', d.id === `day-${i}`));
    document.querySelectorAll('#summary-table tr[data-row]').forEach(tr => tr.classList.toggle('is-active', +tr.dataset.row === i));
    document.querySelectorAll('#summary-table tr[data-legs]').forEach(tr => tr.classList.toggle('is-active', +tr.dataset.legs === i));
    if (scrollLane) {
      const g = document.querySelector(`.ct-g[data-lane="${i}"] .ct-block`);
      const sc = byId('ctl-scroll');
      if (g && sc) {
        const left = g.offsetLeft - 24;
        if (left < sc.scrollLeft || left > sc.scrollLeft + sc.clientWidth - 80) sc.scrollTo({ left, behavior: 'smooth' });
      }
    }
  }

  /* ---------- selecting several legs: Ctrl/Shift+click, or Shift+drag a box on empty space ---------- */
  const picked = new Set();   // "i:j"
  const pk = (i, j) => i + ':' + j;
  function pickedList() {
    return [...picked].map(k => k.split(':').map(Number)).filter(([i, j]) => state.days[i] && state.days[i].legs[j]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  }
  function paintPicked() {
    document.querySelectorAll('.ct-leg').forEach(b => b.classList.toggle('is-picked', picked.has(pk(+b.dataset.day, +b.dataset.gotoLeg))));
    let bar = byId('pick-bar');
    const n = pickedList().length;
    if (!n) { if (bar) bar.remove(); return; }
    if (!bar) {
      bar = document.createElement('div'); bar.id = 'pick-bar'; bar.className = 'pick-bar'; bar.setAttribute('role', 'status');
      const host = document.querySelector('.chain-tl .ctl-stage') || document.querySelector('.chain-tl');
      host.appendChild(bar);
      bar.addEventListener('click', e => {
        const b = e.target.closest('[data-pick]');
        if (!b) return;
        if (b.dataset.pick === 'clear') clearPicked();
        else nudgePicked(+b.dataset.pick);
      });
    }
    bar.innerHTML = `<b>${n} ${n === 1 ? 'leg' : 'legs'} selected</b><span class="muted">drag one to move all · ← → nudge 5 min (Shift 1 min) · Esc clears</span>
      <span class="pick-btns"><button type="button" class="icon-btn" data-pick="-5" title="5 minutes earlier">−5</button><button type="button" class="icon-btn" data-pick="5" title="5 minutes later">+5</button><button type="button" class="link-btn" data-pick="clear">Clear</button></span>`;
  }
  function clearPicked() { if (!picked.size) return; picked.clear(); paintPicked(); }
  function togglePicked(i, j) { const k = pk(i, j); if (picked.has(k)) picked.delete(k); else picked.add(k); paintPicked(); }
  // where every selected leg is now (typed times are written for all of them when they move)
  function pickedBase() {
    return pickedList().map(([i, j]) => { const t = lastResults[i].legTimes[j]; return { i, j, off: t.off, on: t.on }; });
  }
  function applyPicked(base, delta) {
    const isoOf = a => new Date(Math.floor(a / R.DAY) * R.DAY * 60000).toISOString().slice(0, 10);
    base.forEach(b => {
      const day = state.days[b.i], l = day.legs[b.j];
      if (b.j === 0) {
        const res = lastResults[b.i];
        if (res && res.ciCustom) day.date = isoOf(b.off + delta);
        else if (R.isLockedType(l.type) || !Number.isFinite(R.parseHM(day.ci))) { day.date = isoOf(b.off + delta); day.ci = ''; }
      }
      l.off = hm(b.off + delta); l.turn = '';
      l.on = hm(b.on + delta);
    });
    save();
    update();
  }
  function nudgePicked(min) {
    const base = pickedBase();
    if (!base.length) return;
    pushHistory();
    applyPicked(base, min);
    paintPicked();
  }

  /* ---------- dragging: magnetic snap, whole leg / whole duty, undo ---------- */
  // Drag settings (folded away under "⚙ Drag settings", kept as a fallback). Selecting several legs works with any of them.
  const dragOpts = Object.assign({ leg: true, duty: true, magnet: true, step: 5, ripple: false, ghost: true, legal: false, cursor: true }, loadJSON('dutychain.dragOpts') || {});
  const saveDragOpts = () => saveJSON('dutychain.dragOpts', dragOpts);

  const hist = { undo: [], redo: [] };
  const snap = () => JSON.stringify(state.days);
  function pushHistory() {
    hist.undo.push(snap());
    if (hist.undo.length > 80) hist.undo.shift();
    hist.redo = [];
    historyButtons();
  }
  function historyButtons() {
    const u = byId('btn-undo'), r = byId('btn-redo');
    if (u) u.disabled = !hist.undo.length;
    if (r) r.disabled = !hist.redo.length;
  }
  function restore(from, to) {
    if (!from.length) return;
    to.push(snap());
    state.days = JSON.parse(from.pop());
    tlFitPending = true;
    save();
    renderChain();
    historyButtons();
  }
  const undo = () => restore(hist.undo, hist.redo);
  const redo = () => restore(hist.redo, hist.undo);

  // Times worth snapping to while dragging
  function snapTargets(kind, i, j) {
    const r = lastResults[i], prev = lastResults[i - 1];
    const out = [];
    if (!r || !r.complete) return out;
    const l0 = state.days[i].legs[0];
    if (kind === 'on') out.push({ t: fdpLimit(r), label: 'Max FDP', strong: true });
    if (kind === 'on' && r.splitValid) out.push({ t: r.ci + r.maxDp - r.checkOut, label: 'Max DP', strong: true });
    const sp = r.split;
    if (sp && sp.ob1 != null) {
      const shortest = (min, name) => out.push({ t: sp.ob1 + R.REF.Split_CheckOut + min, label: name, strong: true });
      if (kind === 'ci2') { shortest(R.REF.Split_MinGap, 'Shortest Split'); shortest(R.REF.Break_MinGap, 'Shortest Break'); }
      if ((kind === 'off' || kind === 'leg') && j === sp.k + 1) {
        const rp = R.REF.Split_CheckOut + R.REF.Split_Report2;
        out.push({ t: sp.ob1 + R.REF.Split_MinGap + rp, label: 'Shortest Split', strong: true });
        out.push({ t: sp.ob1 + R.REF.Break_MinGap + rp, label: 'Shortest Break', strong: true });
      }
    }
    if (kind === 'on' && j === state.days[i].legs.length - 1 && r.lob) {
      const L = r.lob;
      if (L.duty && L.duty.t != null && !L.duty.open) out.push({ t: L.duty.t, label: 'Latest OB · ' + (L.dutyBy || 'FDP'), strong: true });
      if (L.rest && L.rest.t != null && !L.rest.open) out.push({ t: L.rest.t, label: 'Latest OB · rest', strong: true });
    }
    if ((kind === 'off' || kind === 'leg') && j > 0) out.push({ t: r.legTimes[j - 1].on + state.est.turnaround, label: 'Standard turnaround', strong: true });
    if (kind === 'ci' || kind === 'duty') {
      if (prev && prev.eciApplied != null) out.push({ t: prev.eciApplied, label: 'Earliest legal check-in', strong: true });
      if (kind === 'ci' && r.ciLocked) out.push({ t: r.legTimes[0].off - R.depOffset(l0.type), label: 'Standard report', strong: true });
    }
    if ((kind === 'off' || kind === 'leg') && j === 0 && prev && prev.eciApplied != null) {
      out.push({ t: prev.eciApplied + R.depOffset(l0.type), label: 'Earliest legal departure', strong: true });
    }
    return out;
  }

  // Moving a whole duty: shift every typed time of that day by the same amount
  function dutyAnchor(i) {
    const day = state.days[i], r = lastResults[i];
    const ciTyped = Number.isFinite(R.parseHM(day.ci));
    const off0Typed = Number.isFinite(R.parseHM(day.legs[0].off));
    const ciAnchored = ciTyped && (!r.ciLocked || !off0Typed);
    return {
      ci: ciTyped ? r.ci : null,
      ci2: Number.isFinite(R.parseHM(day.ci2)) && r.split && r.split.ci2 != null ? r.split.ci2 : null,
      co: Number.isFinite(R.parseHM(day.checkout)) && r.co != null ? r.co : null,   // a late check-out moves with the duty
      offs: day.legs.map((l, j) => Number.isFinite(R.parseHM(l.off)) ? r.legTimes[j].off : null),
      ons: day.legs.map((l, j) => Number.isFinite(R.parseHM(l.on)) ? r.legTimes[j].on : null),
      anchor: ciAnchored ? r.ci : r.legTimes[0].off
    };
  }
  function applyDuty(i, base, delta) {
    const day = state.days[i];
    if (base.ci != null) day.ci = hm(base.ci + delta);
    if (base.ci2 != null) day.ci2 = hm(base.ci2 + delta);
    if (base.co != null) day.checkout = hm(base.co + delta);
    base.offs.forEach((t, j) => { if (t != null) day.legs[j].off = hm(t + delta); });
    base.ons.forEach((t, j) => { if (t != null) day.legs[j].on = hm(t + delta); });
    day.date = new Date(Math.floor((base.anchor + delta) / R.DAY) * R.DAY * 60000).toISOString().slice(0, 10);
    save();
    update();
  }
  // Moving a whole leg: the off-block moves and a typed on-block moves with it
  function applyLeg(i, j, base, off) {
    const day = state.days[i], l = day.legs[j];
    if (j === 0) {
      const res = lastResults[i];
      const isoOf = a => new Date(Math.floor(a / R.DAY) * R.DAY * 60000).toISOString().slice(0, 10);
      if (res.ciCustom) day.date = isoOf(off);
      else if (R.isLockedType(l.type) || !Number.isFinite(R.parseHM(day.ci))) { day.date = isoOf(off); day.ci = ''; }
      l.off = hm(off);
    } else {
      const prevOn = lastResults[i].legTimes[j - 1].on;
      off = Math.max(prevOn, off);
      l.turn = dur(off - prevOn); l.off = '';
    }
    if (base.onTyped) l.on = hm(base.on + (off - base.off));
    save();
    update();
  }

  // Does day i (or the rest on either side of it) break a limit?
  function violates(res, i) {
    const r = res[i], p = res[i - 1];
    if (!r || !r.complete) return false;
    return r.fdp > r.maxFdp || (r.splitValid && r.dpMargin < 0) || !!r.sectorsOver || (r.buffer != null && r.buffer < 0) || (!!p && p.buffer != null && p.buffer < 0);
  }
  function whyViolates(res, i) {
    const r = res[i], p = res[i - 1];
    if (r && r.complete && r.fdp > r.maxFdp) return 'Max FDP';
    if (r && r.complete && r.splitValid && r.dpMargin < 0) return 'Max DP';
    if (r && r.complete && r.sectorsOver) return `max ${r.sectorLimit} legs`;
    if (r && r.buffer != null && r.buffer < 0) return 'Min rest after';
    if (p && p.buffer != null && p.buffer < 0) return 'Min rest before';
    return 'limit';
  }
  // Apply the current drag to a time; used for real moves and for quiet trials
  function doApply(a) {
    if (drag.kind === 'duty') applyDuty(drag.i, drag.base, a - drag.abs0);
    else if (drag.kind === 'multi') applyPicked(drag.base, a - drag.abs0);
    else if (drag.kind === 'leg') applyLeg(drag.i, drag.j, drag.base, a);
    else applyTime(drag.kind, drag.i, drag.j, a, true);
    if (dragOpts.ripple && drag.ripple && drag.ripple.later.length) {
      // later legs with fixed times move by the same amount as this leg's on-block
      const day = state.days[drag.i];
      const dlt = lastResults[drag.i].legTimes[drag.j].on - drag.ripple.origOn;
      drag.ripple.later.forEach(x => {
        if (x.off != null) day.legs[x.k].off = hm(x.off + dlt);
        if (x.on != null) day.legs[x.k].on = hm(x.on + dlt);
      });
      update();
    }
  }
  // Try a move without saving or redrawing, and return the results it would give
  function trial(a) {
    const keepDays = JSON.stringify(state.days), keepRes = lastResults, keepQuiet = quiet;
    quiet = true;
    doApply(a);
    const res = lastResults;
    state.days = JSON.parse(keepDays);
    lastResults = keepRes;
    quiet = keepQuiet;
    return res;
  }

  // Double-click a handle to type its time
  function openEditor(h, anchor) {
    closeEditor();
    const kind = h.dataset.drag, i = +h.dataset.day, j = +h.dataset.leg || 0;
    if (anchor) h = anchor;
    const cur = currentAbs(kind, i, j);
    const names = { ci: 'Check-in', ci2: '2nd check-in', co: 'Check-out', off: `Leg ${j + 1} off-block`, on: `Leg ${j + 1} on-block` };
    const rect = h.getBoundingClientRect();
    const box = document.createElement('div');
    box.className = 'ct-editor';
    box.style.left = (rect.left + rect.width / 2) + 'px';
    box.style.top = (rect.top - 6) + 'px';
    // check-out: an "Operational need" tickbox, shown while the time typed is a late check-out
    const res = lastResults[i], day = state.days[i];
    const coNormal = kind === 'co' && res && res.coNormal != null ? res.coNormal : null;
    const opsBox = coNormal == null ? '' : `<label class="ct-editor-ops${day.checkoutMandatory ? ' on' : ''}" title="Late check-out for a mandatory operational need: the full CP rest runs from the late check-out"><input type="checkbox" id="ct-editor-ops"${day.checkoutMandatory ? ' checked' : ''}> Operational need</label>`;
    box.innerHTML = `<label><span>${names[kind]} · UTC</span><input id="ct-editor-input" value="${hm(cur)}" inputmode="numeric" maxlength="5" autocomplete="off"></label>${opsBox}<small>Enter to set · Esc to cancel</small>`;
    document.body.appendChild(box);
    const inp = box.querySelector('#ct-editor-input');
    const ops = box.querySelector('#ct-editor-ops');
    const absOf = t => cur + R.clockDiff(t, R.mod(cur));
    const showOps = () => {
      if (!ops) return;
      const t = R.parseHM(inp.value);
      ops.parentNode.hidden = !(Number.isFinite(t) && absOf(t) > coNormal);   // only for a late check-out
    };
    showOps();
    inp.addEventListener('input', () => { inp.classList.remove('invalid'); showOps(); });
    if (ops) ops.addEventListener('change', () => { ops.parentNode.classList.toggle('on', ops.checked); inp.focus(); });
    // clicks on the tickbox keep the focus in the time box, so the editor stays open
    box.addEventListener('mousedown', ev => { if (ev.target !== inp) ev.preventDefault(); });
    inp.focus(); inp.select();
    inp.addEventListener('keydown', ev => {
      if (ev.key === 'Escape') { ev.preventDefault(); closeEditor(); }
      if (ev.key === 'Enter') {
        ev.preventDefault();
        const t = R.parseHM(inp.value);
        if (!Number.isFinite(t)) { inp.classList.add('invalid'); return; }
        pushHistory();
        closeEditor();
        if (ops) day.checkoutMandatory = ops.checked;
        applyTime(kind, i, j, absOf(t), true);
      }
    });
    inp.addEventListener('blur', () => setTimeout(() => { if (!box.contains(document.activeElement)) closeEditor(); }, 0));
  }
  function closeEditor() { document.querySelectorAll('.ct-editor').forEach(b => b.remove()); }

  /* ---------- the day card opens inside the timeline, under its lane ---------- */
  // The real card is moved (not copied) into the panel, so every field keeps working;
  // a placeholder holds its spot in the list below.
  let reportDay = null, reportLeg = null, reportBarLast = '';
  function returnCard() {
    const slot = byId('rp-card');
    if (!slot) return;
    const card = slot.querySelector('.day');
    if (card) {
      const ph = byId(card.id.replace('day-', 'day-away-'));
      if (ph) ph.replaceWith(card); else card.remove();
    }
    slot.replaceChildren();
  }
  function mountReport() {
    const host = byId('ctl-report'), slot = byId('rp-card'), canvasHost = byId('ctl-canvas');
    if (!host || !slot) return;
    if (reportDay != null && (reportDay < 0 || reportDay >= state.days.length)) reportDay = null;
    returnCard();
    const card = reportDay == null ? null : byId(`day-${reportDay}`);
    if (!card) {
      reportDay = null;
      host.hidden = true;
      if (canvasHost) canvasHost.style.removeProperty('--rp-gap');
      reportBarLast = '';
      return;
    }
    const ph = document.createElement('div');
    ph.className = 'day-away';
    ph.id = `day-away-${reportDay}`;
    ph.innerHTML = `<span>Day ${reportDay + 1} is open in the chain timeline.</span>
      <button type="button" class="link-btn" data-act="rp-show">Show it</button>
      <button type="button" class="link-btn" data-act="rp-list">Put it back here</button>`;
    card.before(ph);
    slot.appendChild(card);
    host.hidden = false;
    host.style.top = `${1 + 162 + reportDay * 140 + 6}px`;   // just under the day's lane
    host.style.setProperty('--dc', `var(--d${(reportDay % 4) + 1})`);
    renderReportBar();
    sizeReportGap();
  }
  // the lanes below make room for the panel
  function sizeReportGap() {
    const host = byId('ctl-report'), canvasHost = byId('ctl-canvas');
    if (!host || !canvasHost || host.hidden) return;
    canvasHost.style.setProperty('--rp-gap', (host.offsetHeight + 14) + 'px');
  }
  function renderReportBar() {
    const bar = byId('rp-bar');
    if (!bar || reportDay == null) return;
    const i = reportDay, n = state.days.length, r = lastResults[i];
    const html = `
      <button type="button" class="icon-btn rp-nav" data-act="rp-prev" aria-label="Previous day"${i === 0 ? ' disabled' : ''}>‹</button>
      <span class="rp-title">Day ${i + 1} <small>${esc(state.days[i].date || '')} · of ${n}</small></span>
      <button type="button" class="icon-btn rp-nav" data-act="rp-next" aria-label="Next day"${i >= n - 1 ? ' disabled' : ''}>›</button>
      ${r && r.complete ? `<span class="pill ${statusTone(r.status)}">${esc(r.status)}</span>` : ''}
      <span class="rp-tools">
        <button type="button" class="link-btn" data-act="rp-list">Back to the day list ↓</button>
        <button type="button" class="icon-btn" data-act="rp-close" aria-label="Close" title="Close">×</button>
      </span>`;
    if (html !== reportBarLast) { bar.innerHTML = html; reportBarLast = html; }
  }
  function openReport(i, j, scroll) {
    reportDay = i; reportLeg = j == null ? null : j;
    mountReport();
    setActiveDay(i, scroll === 'lane');
    update();
    const host = byId('ctl-report');
    if (host && !host.hidden && scroll !== false) {
      const rc = host.getBoundingClientRect();
      if (rc.top < 0 || rc.top > window.innerHeight - 160) host.scrollIntoView({ behavior: 'smooth', block: rc.top < 0 ? 'start' : 'nearest' });
    }
  }
  function closeReport() {
    reportDay = null; reportLeg = null;
    mountReport();
    update();
  }
  function openDayCard(i, j) {
    if (reportDay === i) closeReport();
    if (state.days[i].collapsed) setCollapsed(i, false);
    const target = byId(j != null ? `d${i}-l${j}-on` : `day-${i}`);
    if (!target) return;
    setActiveDay(i, false);
    (target.closest('.legs-wrap') || target).scrollIntoView({ behavior: 'smooth', block: j != null ? 'center' : 'start' });
    if (j != null) target.focus({ preventScroll: true });
  }
  // A new duty after the last one, starting at the earliest legal check-in (min rest + CP): that can be the same date
  function addDutyAfterLast() {
    const lastI = state.days.length - 1;
    const last = state.days[lastI], res = lastResults[lastI];
    const lastLeg = last.legs[last.legs.length - 1];
    const ci = res && res.eciApplied != null ? Math.ceil(res.eciApplied / 5) * 5 : null;
    const type = last.nextType || 'PAX';
    const nd = { ...dutyDefaults(), woclTz: last.woclTz, legs: [leg(type, lastLeg ? lastLeg.to : '', '', '', '')] };
    if (ci != null) {
      nd.date = new Date(Math.floor(ci / R.DAY) * R.DAY * 60000).toISOString().slice(0, 10);
      nd.ci = hm(ci);
      nd.legs[0].on = hm(ci + R.depOffset(type) + 60);
    } else {
      nd.date = last.date ? addDays(last.date, 1) : todayIso();
    }
    last.nextCi = '';
    state.days.push(nd);
    activeDay = state.days.length - 1;
    tlFitPending = true;
  }

  /* ---------- inserting legs ---------- */
  // Give leg 1 its current times as typed times, so legs put before it do not move it
  function pinFirstLeg(i) {
    const day = state.days[i], res = lastResults[i], l0 = day.legs[0];
    const t0 = res && res.legTimes && res.legTimes[0];
    if (!l0 || !t0) return;
    if (t0.off != null && !Number.isFinite(R.parseHM(l0.off))) l0.off = hm(t0.off);
    if (t0.on != null && !Number.isFinite(R.parseHM(l0.on))) l0.on = hm(t0.on);
    if (t0.off != null) day.date = new Date(Math.floor(t0.off / R.DAY) * R.DAY * 60000).toISOString().slice(0, 10);
  }
  // after inserting n legs at position p: keep the split break after the same flight, and the check-in on the new leg 1
  function afterInsert(i, p, n) {
    const day = state.days[i];
    if (day.dutyType === 'split' && p <= (+day.breakAfter || 0)) day.breakAfter = (+day.breakAfter || 0) + n;
    if (p === 0) day.ci = '';      // the check-in follows the new leg 1 (an extra report is kept)
    day.sectors = '';
  }
  // a blank 1:00 leg before or after leg j, a standard turnaround away from it
  function insertBlankLeg(i, j, side) {
    const day = state.days[i], res = lastResults[i];
    const lt = res && res.legTimes ? res.legTimes : [];
    const turn = state.est.turnaround;
    if (side === 'before' && j > 0) { insertBlankLeg(i, j - 1, 'after'); return; }   // = after the leg before it
    pushHistory();
    if (side === 'before') {
      // before leg 1: leg 1 keeps its times, the new leg lands a standard turnaround before it
      const t = lt[0], cur = day.legs[0];
      pinFirstLeg(i);
      const on = t && t.off != null ? t.off - turn : null;
      day.legs.splice(0, 0, leg('PAX', '', cur ? cur.from || '' : '', on != null ? hm(on - 60) : '', on != null ? hm(on) : ''));
      if (on != null) day.date = new Date(Math.floor((on - 60) / R.DAY) * R.DAY * 60000).toISOString().slice(0, 10);
      afterInsert(i, 0, 1);
    } else {
      // after leg j: the off-block follows leg j by the standard turnaround (later legs move along unless their times are typed)
      const t = lt[j], cur = day.legs[j], nxt = day.legs[j + 1];
      const off = t && t.on != null ? t.on + turn : null;
      day.legs.splice(j + 1, 0, leg('PAX', cur ? cur.to || '' : '', nxt && nxt.from && (!cur || nxt.from !== cur.to) ? nxt.from : '', '', off != null ? hm(off + 60) : ''));
      afterInsert(i, j + 1, 1);
    }
    activeDay = i;
    save(); renderChain();
  }

  document.addEventListener('change', e => {
    const el = e.target;
    if (!el.dataset || el.dataset.leg == null || (el.dataset.field !== 'from' && el.dataset.field !== 'to')) return;
    const day = state.days[+el.dataset.day], l = day && day.legs[+el.dataset.leg];
    if (!l) return;
    learnCodeFix(l, el.dataset.field, el.value);
    save(); update();
  });

  /* ---------- quick summary on hovering a day tab ---------- */
  let peekTimer = 0, peekDay = null;
  function peekHTML(i) {
    const r = lastResults[i], day = state.days[i];
    if (!r) return '';
    const codes = day.legs.length ? day.legs.map(l => (l.from || '····').toUpperCase()).concat((day.legs[day.legs.length - 1].to || '····').toUpperCase()).join('–') : '';
    const head = `<div class="peek-head"><b>Day ${i + 1}</b><span class="muted">${esc(day.date || '')}</span><span class="peek-route">${esc(codes)}</span>
      ${r.complete ? `<span class="pill ${statusTone(r.status)}">${esc(r.status)}</span>` : ''}</div>`;
    if (!r.complete) return head + `<p class="muted peek-note">Incomplete: ${esc((r.errors[0] || r.warnings[0] || 'add the times'))}</p>`;
    // only what the timeline does not already show; each row shows the figure, the explanation sits behind an ⓘ
    const info = t => !t ? '' : `<span class="peek-i" tabindex="0" aria-label="${esc(t)}">i<span class="peek-tip" role="tooltip">${esc(t)}</span></span>`;
    const row = (k, v, t) => `<div><dt>${k}${info(t)}</dt><dd>${v}</dd></div>`;
    const buf = v => `<span class="${v < 0 ? 'tone-bad' : v < R.REF.Watch_Threshold ? 'tone-watch' : 'tone-ok'}">${signed(v)}</span>`;
    const parts = [`${dur(r.baseMax)}`];
    if (r.woclDed) parts.push(`− ${dur(r.woclDed)} WOCL`);
    if (r.sectorDed) parts.push(`− ${dur(r.sectorDed)} sectors`);
    if (r.ext) parts.push(`+ ${dur(R.REF.Ext_FDP)} extension`);
    const sum = r.baseMax - r.woclDed - r.sectorDed + (r.ext ? R.REF.Ext_FDP : 0);
    if (Math.floor(sum + 1e-9) > r.maxFdp) parts.push(`→ capped at the night limit ${dur(R.REF.Night_MaxFDP)}`);
    const maxWhy = parts.length > 1 ? `${dur(r.maxFdp)} = ${parts.join(' ')}` : `${dur(r.baseMax)} base, no deductions`;
    const tzr = String(r.tzr).startsWith('TZR');
    const sp = r.split && r.split.ground != null ? r.split : null;
    const restWhy = r.eciApplied == null ? '' : `Minimum rest ends ${vtz(r.eciMin, r, lastArr(r))}` +
      (r.cp ? `, + ${dur(r.cp)} company policy rest` : '') +
      (r.cpCut ? ` (${dur(r.cpFull)} − ${dur(r.cpCut)} late check-out)` : r.coOps ? ' from the late check-out (operational need)' : '') + '.';
    return head + `<div class="peek-meters">${headHTML(r)}</div>
      <dl class="peek-kv">
        ${row('Check-in', vtz(r.ci, r, firstDep(r)))}
        ${row('FDP buffer', buf(r.margin), `Time left before Max FDP (${dur(r.maxFdp)}).`)}
        ${r.splitValid ? row('DP buffer', buf(r.dpMargin), `Time left before Max DP (${dur(r.maxDp)}) for this ${r.breakType.toLowerCase()} duty.`) : ''}
        ${sp ? row(r.splitValid ? esc(r.breakType) : 'Break', `<span class="${r.splitValid ? '' : 'tone-bad'}">${dur(sp.ground)}</span>`,
          `On-block to off-block, including the 0:15 check-out and 0:30 check-in.` + (r.splitValid ? '' : ` Too short: a Break needs ${dur(R.REF.Break_MinGap)} and a Split ${dur(R.REF.Split_MinGap)} without them, so the day counts as a standard duty.`)) : ''}
        ${row('Rest buffer', r.buffer != null ? buf(r.buffer) : '<span class="muted">–</span>', r.buffer != null ? 'Time between the earliest legal check-in (minimum rest + CP) and the next check-in.' : 'No next duty in the chain to check the rest against.')}
        ${r.eciApplied != null ? row('Earliest next CI', vtz(r.eciApplied, r, lastArr(r)), restWhy) : ''}
        ${row('WOCL overlap', dur(r.woclOverlap || 0), r.woclOverlap
          ? `The FDP ${r.woclFlag === 'YES starts' ? 'starts in' : 'crosses'} the WOCL (02:00–05:59): Max FDP − ${dur(r.woclDed)}.`
          : 'The FDP does not touch the WOCL (02:00–05:59).')}
        ${row('Max FDP', dur(r.maxFdp), maxWhy)}
        ${row('Time zones', r.tzDiff != null ? `${Math.round(r.tzDiff * 100) / 100} h` : '<span class="muted">–</span>',
          r.tzDiff != null ? `Winter time difference ${r.tzPair}. Time-zone rest (TZR): ${tzr ? 'applies' : 'not needed'} (from ${R.REF.TZR_Threshold} zones).` : 'Enter both airport codes to work it out.')}
        ${r.ext && !r.restError ? row('Rest after ext.', `+${dur(r.extRestAdd)}`, `Added to the minimum rest after the extension: ${r.extRestWhy}.`) : ''}
      </dl>
      <p class="peek-foot muted">Click the tab for the full report</p>`;
  }
  function schedulePeek(tab) {
    const i = +tab.dataset.day;
    if (peekDay === i && byId('ct-peek')) return;
    clearTimeout(peekTimer);
    clearTimeout(peekHideTimer);
    peekTimer = setTimeout(() => showPeek(tab, i), 280);
  }
  // the summary stays open while the mouse moves from the tab onto it, so its ⓘ icons can be hovered
  let peekHideTimer = 0;
  function hidePeekSoon() { clearTimeout(peekHideTimer); peekHideTimer = setTimeout(hidePeek, 250); }
  function showPeek(tab, i) {
    if (!tab.isConnected || drag || (reportDay === i && reportLeg == null)) return;
    let p = byId('ct-peek');
    if (!p) {
      p = document.createElement('div'); p.id = 'ct-peek'; p.className = 'ct-peek'; p.setAttribute('role', 'tooltip'); document.body.appendChild(p);
      p.addEventListener('pointerenter', () => clearTimeout(peekHideTimer));
      p.addEventListener('pointerleave', hidePeekSoon);
    }
    p.innerHTML = peekHTML(i);
    peekDay = i;
    const rc = tab.getBoundingClientRect();
    const w = p.offsetWidth, h = p.offsetHeight;
    p.style.left = Math.max(8, Math.min(rc.left, window.innerWidth - w - 8)) + 'px';
    p.style.top = (rc.bottom + 8 + h <= window.innerHeight - 8 ? rc.bottom + 8 : Math.max(8, rc.top - h - 8)) + 'px';
  }
  function hidePeek() {
    clearTimeout(peekTimer);
    clearTimeout(peekHideTimer);
    peekDay = null;
    const p = byId('ct-peek');
    if (p) p.remove();
  }

  /* ---------- moving duties between days ----------
     The dates stay with the day numbers: swapping Day 1 and Day 2 moves the legs, check-in and settings,
     and each duty takes the date of the day it moves to. */
  const SLOT_KEYS = ['date', 'nextCi', 'nextType', 'collapsed'];
  const slotOf = d => Object.fromEntries(SLOT_KEYS.map(k => [k, d[k]]));
  function swapDays(a, b) {
    const A = state.days[a], B = state.days[b];
    if (!A || !B || a === b) return;
    pushHistory();
    const sa = slotOf(A), sb = slotOf(B);
    state.days[a] = Object.assign({}, B, sa);
    state.days[b] = Object.assign({}, A, sb);
    if (reportDay === a || reportDay === b) { reportDay = null; reportLeg = null; }
    tlFitPending = true;
    save(); renderChain();
    toast(`Day ${a + 1} and Day ${b + 1} swapped. The dates stay with the day numbers.`, { tone: 'ok', action: 'Undo', run: undo });
  }
  // a blank duty at Day i; Day i and everything after it move one day later (dates stay with the day numbers)
  function insertDayBefore(i) {
    const old = state.days;
    if (!old[i]) return;
    pushHistory();
    const prev = old[i - 1], cur = old[i];
    // the new duty starts where the day before ends and ends where the moved duty starts
    const fromApt = prev && prev.legs.length ? prev.legs[prev.legs.length - 1].to : '';
    const toApt = cur.legs[0] ? cur.legs[0].from : '';
    const blank = { ...dutyDefaults(), woclTz: cur.woclTz, hb: false, legs: [leg('PAX', fromApt || '', toApt || '')] };
    const dates = old.map(d => d.date);
    const lastSlot = slotOf(old[old.length - 1]);
    const list = old.slice(0, i).concat([blank], old.slice(i));
    list.forEach((d, k) => { if (k >= i) d.date = k < dates.length ? dates[k] : addDays(dates[dates.length - 1] || todayIso(), 1); });
    // the "next duty" inputs belong to the last day
    old[old.length - 1].nextCi = '';
    Object.assign(list[list.length - 1], { nextCi: lastSlot.nextCi, nextType: lastSlot.nextType });
    state.days = list;
    if (reportDay != null && reportDay >= i) reportDay++;
    tlFitPending = true;
    save(); renderChain();
    toast(`New Day ${i + 1} added; the duty that was Day ${i + 1} is now Day ${i + 2}.`, { tone: 'ok', action: 'Undo', run: undo });
  }
  function moveMenuItems(i) {
    const n = state.days.length;
    return [
      { head: `Move this duty <span>dates stay with the day numbers</span>` },
      ...(i > 0 ? [{ label: `Swap with Day ${i}`, hint: state.days[i - 1].date || '', run: () => swapDays(i, i - 1) }] : []),
      ...(i < n - 1 ? [{ label: `Swap with Day ${i + 2}`, hint: state.days[i + 1].date || '', run: () => swapDays(i, i + 1) }] : []),
      { label: `New blank Day ${i + 1}`, hint: `this duty → Day ${i + 2}`, run: () => insertDayBefore(i) }
    ];
  }

  // keep the panel's index right when a day before it is deleted
  function reportOnDelete(i) {
    if (reportDay == null) return;
    if (reportDay === i) { reportDay = null; reportLeg = null; } else if (reportDay > i) reportDay--;
  }

  /* ---------- overview strip: the whole chain, with the visible part marked ---------- */
  function renderOverview(results) {
    const ov = byId('ctl-overview'), sc = byId('ctl-scroll');
    if (!ov || !sc) return;
    const span = tlEnd - tlStart;
    if (!(span > 0)) { ov.innerHTML = ''; return; }
    const pc = t => ((t - tlStart) / span * 100).toFixed(2) + '%';
    const wc = (a, b) => (Math.max(0, b - a) / span * 100).toFixed(2) + '%';
    const n = Math.max(1, results.length);
    let html = '';
    results.forEach((r, i) => {
      if (!r.complete) return;
      const top = (i / n * 100).toFixed(1) + '%', h = (100 / n).toFixed(1) + '%';
      html += `<i class="ov-duty" style="left:${pc(r.ci)};width:${wc(r.ci, r.co)};top:${top};height:${h}"></i>`;
      r.legTimes.forEach((t, j) => {
        html += `<i class="ov-leg ${TYPE_CLASS(state.days[i].legs[j].type)}" style="left:${pc(t.off)};width:${wc(t.off, t.on)};top:${top};height:${h}"></i>`;
      });
    });
    const sw = sc.scrollWidth || 1;
    html += `<div class="ov-view" id="ov-view" style="left:${(sc.scrollLeft / sw * 100).toFixed(2)}%;width:${Math.min(100, sc.clientWidth / sw * 100).toFixed(2)}%"></div>`;
    ov.innerHTML = html;
  }
  function syncOverview() {
    const v = byId('ov-view'), sc = byId('ctl-scroll');
    if (!v || !sc) return;
    const sw = sc.scrollWidth || 1;
    v.style.left = (sc.scrollLeft / sw * 100).toFixed(2) + '%';
    v.style.width = Math.min(100, sc.clientWidth / sw * 100).toFixed(2) + '%';
  }

  // Zoom so one duty (with its Max FDP and latest on-block) fills the view
  function zoomToDay(i) {
    const r = lastResults[i], sc = byId('ctl-scroll');
    if (!r || !r.complete || !sc) return;
    const L = r.lob && r.lob.binding && r.lob.binding.t != null && !r.lob.binding.open ? r.lob.binding.t : r.co;
    const a = r.ci - 60, b = Math.max(r.co, fdpLimit(r), L, r.splitValid ? r.ci + r.maxDp : -Infinity) + 120;
    const fit = TL_SCALES.filter(x => (b - a) / 60 * x <= sc.clientWidth - 40);
    tlScale = fit.length ? fit[fit.length - 1] : TL_SCALES[0];
    update();
    sc.scrollTo({ left: Math.max(0, (a - tlStart) * (tlScale / 60)), behavior: 'smooth' });
    setActiveDay(i, false);
  }

  /* ---------- right-click menu on legs and day tabs ---------- */
  function closeMenu() {
    document.querySelectorAll('.ct-menu').forEach(m => m.remove());
    document.querySelectorAll('.ct-leg.is-menu').forEach(b => b.classList.remove('is-menu'));
    menuLeg = null;
    menuAdd = null;
  }
  // `aboveY`: the top of the thing the menu drops from; when the menu does not fit below it opens above,
  // so it never covers that thing
  function openMenu(x, y, items, aboveY) {
    closeMenu();
    const m = document.createElement('div');
    m.className = 'ct-menu';
    m.setAttribute('role', 'menu');
    m.innerHTML = items.map((it, k) => it.head ? `<div class="ct-menu-head">${it.head}</div>`
      : it.sep ? '<div class="ct-menu-sep"></div>'
      : `<button type="button" role="menuitem" data-k="${k}"${it.disabled ? ' disabled' : ''} class="${it.danger ? 'danger' : ''}${it.on ? ' on' : ''}">${it.icon ? `<i class="${it.icon}"></i>` : ''}${it.label}${it.hint ? `<small>${it.hint}</small>` : ''}</button>`).join('');
    document.body.appendChild(m);
    const w = m.offsetWidth, h = m.offsetHeight;
    m.style.left = Math.min(x, window.innerWidth - w - 8) + 'px';
    const fitsBelow = y + h <= window.innerHeight - 8;
    m.style.top = (fitsBelow || aboveY == null ? Math.max(8, Math.min(y, window.innerHeight - h - 8))
      : Math.max(8, aboveY - h - 6)) + 'px';
    m.addEventListener('click', e => {
      const b = e.target.closest('button[data-k]');
      if (!b || b.disabled) return;
      closeMenu();
      items[+b.dataset.k].run();
    });
    const first = m.querySelector('button:not([disabled])');
    if (first) first.focus();
  }
  // What a split after leg j would give with the times as they are now, without changing anything
  function splitPreview(i, j) {
    const day = state.days[i];
    const r = R.computeDuty(Object.assign({}, day, { dutyType: 'split', ext: false, breakAfter: j, ci2: '' }), estOf());
    if (!r.complete || !r.split || r.split.gap == null) return null;
    return { valid: r.splitValid, type: r.breakType, gap: r.split.gap };
  }

  // A small dialog with a message and a row of choices. Esc / clicking outside = the last choice.
  function askDialog(title, bodyHTML, choices, opts) {
    const cancelable = !!(opts && opts.cancel);
    document.querySelectorAll('.ask-back').forEach(x => x.remove());
    const back = document.createElement('div');
    back.className = 'rd-back ask-back';
    back.innerHTML = `<div class="rd ask" role="dialog" aria-modal="true" aria-labelledby="ask-title">
        <header class="rd-head"><h2 id="ask-title">${title}</h2></header>
        <div class="ask-body">${bodyHTML}</div>
        <footer class="rd-foot ask-foot">${choices.map((c, k) => `<button type="button" class="btn${c.primary ? '' : ' ghost'}${c.danger ? ' ask-danger' : ''}" data-k="${k}">${c.label}${c.hint ? `<small>${c.hint}</small>` : ''}</button>`).join('')}</footer>
      </div>`;
    document.body.appendChild(back);
    const done = k => { back.remove(); const c = choices[k]; if (c && c.run) c.run(); };
    back.addEventListener('click', e => {
      const b = e.target.closest('button[data-k]');
      if (b) done(+b.dataset.k); else if (e.target === back) { if (cancelable) back.remove(); else done(choices.length - 1); }
    });
    back.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); if (cancelable) back.remove(); else done(choices.length - 1); } });
    const first = back.querySelector('.btn:not(.ghost)') || back.querySelector('.btn');
    if (first) first.focus();
  }

  // After a split duty is chosen: if the break is too short, ask whether to move the leg after it
  // (and the legs behind it) to the shortest Split or Break. Nothing moves unless the user says so.
  function promptSplitIfShort(i) {
    const r = lastResults[i], day = state.days[i];
    if (!r || !r.complete || !r.split || r.split.gap == null || r.splitValid) return;
    const sp = r.split, k = sp.k, nxt = day.legs[k + 1], t2 = r.legTimes[k + 1];
    if (!nxt || !t2 || t2.off == null) return;
    const apt = depApt(r, k + 1);
    const target = min => sp.ob1 + R.REF.Split_CheckOut + min + R.REF.Split_Report2;   // off-block that gives exactly that break
    const move = off => {
      const delta = off - t2.off;
      pushHistory();
      nxt.turn = dur(off - sp.ob1);
      nxt.off = '';
      if (Number.isFinite(R.parseHM(nxt.on))) nxt.on = hm(t2.on + delta);
      for (let m = k + 2; m < day.legs.length; m++) {
        const lm = day.legs[m], tm = r.legTimes[m];
        if (Number.isFinite(R.parseHM(lm.off))) lm.off = hm(tm.off + delta);
        if (Number.isFinite(R.parseHM(lm.on))) lm.on = hm(tm.on + delta);
      }
      day.ci2 = '';
      save(); renderChain();
    };
    const opt2 = (name, min) => {
      const off = target(min);
      return { label: `Move to the shortest ${name}`, hint: `leg ${k + 2} → ${vtz(off, r, apt)} (${signed(off - t2.off)})`, primary: name === 'Split', run: () => move(off) };
    };
    const later = day.legs.length > k + 3 ? ` Legs ${k + 3}–${day.legs.length} move by the same amount.`
      : day.legs.length === k + 3 ? ` Leg ${k + 3} moves by the same amount.` : '';
    askDialog(`Day ${i + 1}: break too short`,
      `<p>The break after leg ${k + 1} is <b>${dur(sp.gap)}</b> (check-out ${vtz(sp.co1, r, arrApt(r, k))} to 2nd check-in ${vtz(sp.ci2, r, arrApt(r, k))}).
        A Break needs <b>${dur(R.REF.Break_MinGap)}</b> (Max DP ${dur(R.REF.MaxDP_Break)}), a Split <b>${dur(R.REF.Split_MinGap)}</b> (Max DP ${dur(R.REF.MaxDP_Split)}), not counting the 0:15 check-out and the 0:30 check-in.</p>
       <p>Move leg ${k + 2} (${esc(legCodes(nxt))}) later?${later} If you keep the times, the day is calculated as a standard duty and listed under Violations.</p>`,
      [opt2('Split', R.REF.Split_MinGap), opt2('Break', R.REF.Break_MinGap),
       { label: 'Back to standard duty', run: () => { pushHistory(); day.dutyType = 'std'; day.ci2 = ''; save(); renderChain(); } },
       { label: 'Keep the times' }]);
  }
  // After Extension is chosen: ask whether the rest afterwards gets +2:00 (full CP rest before) or +4:00
  function promptExtRest(i) {
    const day = state.days[i], prev = i > 0 ? lastResults[i - 1] : null;
    const full = prev && prev.complete && prev.buffer != null ? prev.buffer >= 0 : null;
    const before = prev && prev.restAvailable != null && prev.eciApplied != null
      ? `<p>Rest before this duty: <b>${dur(prev.restAvailable)}</b> available, <b>${dur(prev.eciApplied - prev.co)}</b> required${prev.cp ? ` incl. ${dur(prev.cp)} CP` : ''}: ${full ? 'full company-policy rest was given.' : '<b>not</b> the full company-policy rest.'}</p>`
      : '<p>There is no duty before this one in the chain, so the page cannot tell whether the crew had full company-policy rest.</p>';
    const set = v => () => { pushHistory(); day.extRest = v; save(); renderChain(); };
    askDialog(`Day ${i + 1}: rest after the extension`,
      `<p>After an extended FDP the minimum rest is increased by <b>4:00</b>, or by <b>2:00</b> if the crew had full company-policy rest before this duty.</p>${before}`,
      [{ label: '+2:00', hint: 'full CP rest before', primary: full === true, run: set('2') },
       { label: '+4:00', hint: 'no full CP rest before', primary: full !== true, run: set('4') }], { cancel: true });
  }
  let menuLeg = null;   // the flight whose menu is open: Ctrl+V reads a screenshot into it
  let menuAdd = null;   // target of the open "+" menu (add:i after the last leg, pre:i before leg 1): Ctrl+V reads into it
  function legMenu(i, j, x, y, aboveY) {
    const day = state.days[i], l = day.legs[j], t = lastResults[i].legTimes[j];
    const n = day.legs.length;
    const change = fn => { pushHistory(); fn(); save(); renderChain(); };
    const isBrk = day.dutyType === 'split' && +day.breakAfter === j;
    const sp = j < n - 1 && !isBrk ? splitPreview(i, j) : null;
    const minBreak = R.REF.Break_MinGap;
    const splitHint = !sp ? '' : sp.valid ? `${sp.type} ${dur(sp.gap)}` : `too short: ${dur(sp.gap)} < ${dur(minBreak)}`;
    const items = [
      { head: `Day ${i + 1} · Leg ${j + 1} <span>${esc(legCodes(l))} · ${vtz(t.off, lastResults[i], t.from)} – ${vtz(t.on, lastResults[i], t.to)}</span>` },
      ...R.DEP_TYPES.map(tp => ({ label: tp, icon: `mi-dot ${TYPE_CLASS(tp)}`, on: l.type === tp, run: () => change(() => { l.type = tp; }) })),
      { sep: true },
      { label: 'Open day report', hint: 'double-click', run: () => openReport(i, j) },
      { label: 'Read screenshot into this leg…', hint: 'or Ctrl+V now', run: () => readForLeg(i, j) },
      { label: picked.has(pk(i, j)) ? 'Unselect this leg' : 'Select this leg', hint: 'Ctrl+click', run: () => togglePicked(i, j) },
      ...(j < n - 1 ? [{ label: 'Select this and later legs', hint: `legs ${j + 1}–${n}`, run: () => { for (let k = j; k < n; k++) picked.add(pk(i, k)); paintPicked(); } }] : []),
      { label: 'Add a leg before', hint: 'blank, 1:00', run: () => insertBlankLeg(i, j, 'before') },
      { label: 'Add a leg after', hint: 'blank, 1:00', run: () => insertBlankLeg(i, j, 'after') },
      { label: 'Edit off-block…', hint: hm(t.off) + ' UTC', run: () => { const h = byId(`h-off-${i}-${j}`); if (h) openEditor(h); } },
      { label: 'Edit on-block…', hint: hm(t.on) + ' UTC', run: () => { const h = byId(`h-on-${i}-${j}`); if (h) openEditor(h); } },
      { sep: true },
      ...(j < n - 1 ? [{
        label: isBrk ? 'Split break is after this leg' : 'Split duty: break after this leg',
        on: isBrk, danger: !!sp && !sp.valid, hint: splitHint,
        run: () => {
          change(() => { day.dutyType = 'split'; day.ext = false; day.breakAfter = j; day.ci2 = ''; });
          promptSplitIfShort(i);
        }
      }] : []),
      ...(day.dutyType === 'split' ? [{ label: 'Back to standard duty', run: () => change(() => { day.dutyType = 'std'; day.ci2 = ''; }) }] : []),
      { sep: true },
      { label: 'Insert leg after', run: () => change(() => {
          day.legs.splice(j + 1, 0, leg('PAX', l.to || '', j + 1 < n ? day.legs[j + 1].from : '', '', hm(t.on + state.est.turnaround + 60)));
        }) },
      ...(j > 0 ? [{ label: 'Reset turnaround', hint: dur(state.est.turnaround), disabled: !l.turn && !l.off, run: () => change(() => { l.turn = ''; l.off = ''; }) }] : []),
      { label: 'Show in the day list', run: () => openDayCard(i, j) },
      { sep: true },
      { label: 'Delete leg', danger: true, disabled: n < 2, hint: n < 2 ? 'only leg' : '', run: () => change(() => { day.legs.splice(j, 1); }) }
    ];
    openMenu(x, y, items, aboveY);
    menuLeg = { i, j };
    const lb = byId(`lg-${i}-${j}`);
    if (lb) lb.classList.add('is-menu');
  }
  function dayMenu(i, x, y) {
    const day = state.days[i];
    const items = [
      { head: `Day ${i + 1} <span>${esc(day.date || '')}</span>` },
      { label: 'Open this day here', run: () => openReport(i, null) },
      { label: 'Zoom to this day', run: () => zoomToDay(i) },
      { label: 'Paste screenshot into this day…', run: () => readForDay(i) },
      { label: day.collapsed ? 'Show day report' : 'Minimise day report', run: () => setCollapsed(i, !day.collapsed) },
      { sep: true },
      ...moveMenuItems(i),
      { sep: true },
      { head: `Extra report <span>maintenance etc. · moves with the departure</span>` },
      ...[15, 30, 45, 60].map(m => ({
        label: `+${dur(m)}`, on: (lastResults[i] && lastResults[i].ciExtra) === m,
        hint: lastResults[i] && lastResults[i].legTimes && lastResults[i].legTimes[0] && lastResults[i].legTimes[0].off != null
          ? 'CI ' + vt(lastResults[i].legTimes[0].off - R.depOffset((day.legs[0] || {}).type) - m, lastResults[i], firstDep(lastResults[i])) : '',
        disabled: !(lastResults[i] && lastResults[i].legTimes && lastResults[i].legTimes[0] && lastResults[i].legTimes[0].off != null),
        run: () => { pushHistory(); setExtraReport(i, m); save(); update(); }
      })),
      { label: 'Standard report', hint: day.legs[0] ? dur(R.depOffset(day.legs[0].type)) : '', disabled: !(lastResults[i] && (lastResults[i].ciExtra || lastResults[i].ciCustom)),
        run: () => { pushHistory(); setExtraReport(i, 0); save(); update(); } },
      { sep: true },
      { head: `Check-out <span>a late C/O comes off the CP rest</span>` },
      { label: 'Change check-out…', hint: lastResults[i] && lastResults[i].co != null ? hm(lastResults[i].co) + ' UTC' : '', disabled: !byId(`h-co-${i}`),
        run: () => { const h = byId(`h-co-${i}`); if (h) openEditor(h); } },
      { label: 'Late C/O: operational need', on: !!(lastResults[i] && lastResults[i].coOps),
        disabled: !(lastResults[i] && lastResults[i].lateCheckout > 0), hint: lastResults[i] && lastResults[i].lateCheckout > 0 ? 'full CP from late C/O' : 'no late C/O',
        run: () => { pushHistory(); day.checkoutMandatory = !day.checkoutMandatory; save(); update(); } },
      { sep: true },
      ...[['std', 'Standard'], ['ext', 'Extension'], ['split', 'Split duty']].map(([v, name]) => ({
        label: name, on: (day.dutyType || 'std') === v, disabled: v === 'split' && day.legs.length < 2, hint: v === 'split' && day.legs.length < 2 ? 'needs 2 legs' : '',
        run: () => { const sel = byId(`d${i}-dtype`); if (sel) { sel.value = v; onField({ target: sel }); } }
      })),
      { sep: true },
      { label: 'Add a leg', run: () => { pushHistory(); const res = lastResults[i]; const lastOn = res.legTimes[res.legTimes.length - 1].on; const prev = day.legs[day.legs.length - 1]; day.legs.push(leg('PAX', prev ? prev.to : '', '', '', hm(lastOn + state.est.turnaround + 60))); save(); renderChain(); } },
      { sep: true },
      { label: 'Delete day', danger: true, disabled: state.days.length < 2, run: () => { pushHistory(); reportOnDelete(i); state.days.splice(i, 1); tlFitPending = true; save(); renderChain(); } }
    ];
    openMenu(x, y, items);
  }

  function initTimelineEvents() {
    const sc = byId('ctl-scroll');
    if (!sc) return;
    // working in a day card highlights its lane
    ['chain', 'ctl-report'].forEach(id => {
      const box = byId(id);
      if (!box) return;
      box.addEventListener('focusin', e => { const d = e.target.closest('.day'); if (d) setActiveDay(+d.id.split('-')[1], id === 'chain'); });
      box.addEventListener('pointerover', e => { const d = e.target.closest('.day'); if (d && !drag) setActiveDay(+d.id.split('-')[1], false); });
    });
    // the chain table: hovering a row highlights the day everywhere, clicking opens it in the timeline
    const table = byId('summary-table');
    if (table) {
      table.addEventListener('pointerover', e => { const tr = e.target.closest('tr[data-row], tr[data-legs]'); if (tr && !drag) setActiveDay(+(tr.dataset.row != null ? tr.dataset.row : tr.dataset.legs), false); });
      table.addEventListener('click', e => {
        const tr = e.target.closest('tr[data-row]');
        if (!tr || e.target.closest('input, select, button, a, label')) return;
        openReport(+tr.dataset.row, null, false);
        const host = byId('ctl-report');
        if (host && !host.hidden) host.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
    }
    // keep room for the panel as its height changes
    const rpHost = byId('ctl-report');
    if (rpHost && 'ResizeObserver' in window) new ResizeObserver(() => sizeReportGap()).observe(rpHost);

    let pending = null;      // a leg bar or day tab pressed, not yet dragged
    let pan = null;          // panning the timeline by dragging empty space
    let frame = 0, lastX = 0, mods = { shift: false, alt: false }, edgeLoop = 0;
    let suppressClick = false;
    let band = null;         // Shift + drag selection box

    const beginDrag = (d, e) => {
      closeMenu();
      pushHistory();
      const r = lastResults[d.i], day = state.days[d.i];
      drag = Object.assign(d, { x0: e.clientX, scroll0: sc.scrollLeft, range: chainRange(lastResults), cur: d.abs0, delta: 0, snap: null, blocked: null });
      drag.ghost = { ci: r.ci, co: r.co, legs: r.legTimes.map((t, j) => ({ off: t.off, on: t.on, type: day.legs[j].type })) };
      drag.startViol = violates(lastResults, d.i);
      if (d.kind === 'on' || d.kind === 'off' || d.kind === 'leg') {
        drag.ripple = { origOn: r.legTimes[d.j].on, later: [] };
        for (let k = d.j + 1; k < day.legs.length; k++) {
          drag.ripple.later.push({
            k,
            off: Number.isFinite(R.parseHM(day.legs[k].off)) ? r.legTimes[k].off : null,
            on: Number.isFinite(R.parseHM(day.legs[k].on)) ? r.legTimes[k].on : null
          });
        }
      }
      sc.setPointerCapture(e.pointerId);
      sc.classList.add('is-dragging');
      // no redraw yet: a plain click (or double-click) leaves the handles untouched
    };

    sc.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      suppressClick = false;
      const h = e.target.closest('[data-drag]');
      if (h) {
        // start dragging only once the pointer actually moves, so clicks and double-clicks still work
        e.preventDefault();
        const kind = h.dataset.drag, i = +h.dataset.day, j = +h.dataset.leg || 0;
        tlFocus = h.id;
        pending = { kind, i, j, id: h.id, abs0: currentAbs(kind, i, j), sx: e.clientX };
        return;
      }
      if (e.target.closest('input, select, a, .ct-add-leg, .ct-leg-del')) return;
      const legBtn = e.target.closest('[data-goto-leg]');
      if (legBtn && (e.ctrlKey || e.metaKey || e.shiftKey)) {
        // Ctrl / Shift + click: add the leg to the selection (or take it out)
        e.preventDefault();
        togglePicked(+legBtn.dataset.day, +legBtn.dataset.gotoLeg);
        suppressClick = true;
        return;
      }
      if (legBtn && dragOpts.leg) {
        const i = +legBtn.dataset.day, j = +legBtn.dataset.gotoLeg;
        const t = lastResults[i].legTimes[j];
        if (picked.has(pk(i, j)) && picked.size > 1) {
          // a selected leg: all selected legs move together
          pending = { kind: 'multi', i, j, id: legBtn.id, abs0: t.off, base: pickedBase(), sx: e.clientX };
          return;
        }
        pending = { kind: 'leg', i, j, id: legBtn.id, abs0: t.off, base: { off: t.off, on: t.on, onTyped: Number.isFinite(R.parseHM(state.days[i].legs[j].on)) }, sx: e.clientX };
        return;
      }
      const tab = e.target.closest('.ct-tab');
      if (tab && dragOpts.duty) {
        const i = +tab.dataset.day;
        pending = { kind: 'duty', i, j: 0, id: `tab-${i}`, abs0: lastResults[i].ci, base: dutyAnchor(i), sx: e.clientX };
        return;
      }
      // Shift + drag on empty space: draw a box to select the legs in it
      if (e.pointerType === 'mouse' && e.shiftKey && !e.target.closest('button, .ct-tab')) {
        const cv = sc.querySelector('.ct-canvas');
        if (cv) {
          const rc = cv.getBoundingClientRect();
          e.preventDefault();   // no text selection while drawing the box
          band = { x0: e.clientX - rc.left, y0: e.clientY - rc.top, el: document.createElement('div') };
          band.el.className = 'pick-band';
          cv.appendChild(band.el);
          sc.setPointerCapture(e.pointerId);
          return;
        }
      }
      // empty space: drag to pan the timeline (mouse; touch already pans); a plain click clears the selection
      if (e.pointerType === 'mouse' && !e.target.closest('button, .ct-tab')) {
        clearPicked();
        pan = { x0: e.clientX, s0: sc.scrollLeft };
        sc.setPointerCapture(e.pointerId);
        sc.classList.add('is-panning');
      }
    });

    const process = () => {
      frame = 0;
      if (!drag) return;
      const ppm = tlScale / 60;
      let abs = drag.abs0 + (lastX - drag.x0 + (sc.scrollLeft - drag.scroll0)) / ppm;
      drag.snap = null;
      drag.blocked = null;
      drag.fine = mods.shift;
      let exact = false;
      const step = mods.shift ? 1 : dragOpts.step;
      if (dragOpts.magnet && !mods.shift && !mods.alt) {
        // the pull is measured on screen (about 14 px), so it feels the same at every zoom
        const reach = 14 / ppm;
        let best = null;
        snapTargets(drag.kind === 'multi' ? 'leg' : drag.kind, drag.i, drag.j).forEach(tg => {
          const d = Math.abs(tg.t - abs);
          if (d <= reach && (!best || d < best.d)) best = { d, tg };
        });
        if (!best && tlScale >= 24) {
          // whole hours pull lightly, and only when zoomed in enough for them to be useful
          const hour = Math.round(abs / 60) * 60;
          if (Math.abs(hour - abs) <= 6 / ppm) best = { d: 0, tg: { t: hour, label: hm(hour) } };
        }
        if (best) { abs = best.tg.t; drag.snap = best.tg; exact = true; }
        drag.snapNew = !!drag.snap && drag.lastSnapT !== drag.snap.t;
        drag.lastSnapT = drag.snap ? drag.snap.t : null;
      }
      if (!exact) abs = Math.round(abs / step) * step;
      // Stay legal: stop at the last time that keeps FDP and rest within limits
      if (dragOpts.legal && !drag.startViol) {
        const bad = a => violates(trial(a), drag.i);
        if (bad(abs)) {
          let lo = drag.abs0, hi = abs;
          for (let n = 0; n < 16; n++) { const mid = (lo + hi) / 2; if (bad(mid)) hi = mid; else lo = mid; }
          const why = whyViolates(trial(hi), drag.i);   // the limit that is hit first
          abs = abs > drag.abs0 ? Math.floor(lo) : Math.ceil(lo);
          if (bad(abs)) abs = drag.abs0;
          drag.blocked = why;
          drag.snap = null;
        }
      }
      drag.cur = abs;
      drag.delta = abs - drag.abs0;
      drag.moved = true;
      quiet = true;
      doApply(abs);
      quiet = false;
      save();
      update();
    };

    // auto-scroll when dragging near the left or right edge
    const edgeScroll = () => {
      edgeLoop = 0;
      if (!drag) return;
      const rect = sc.getBoundingClientRect(), zone = 48;
      let v = 0;
      if (lastX < rect.left + zone) v = -Math.min(18, (rect.left + zone - lastX) / 2.5);
      else if (lastX > rect.right - zone) v = Math.min(18, (lastX - (rect.right - zone)) / 2.5);
      if (v) {
        const before = sc.scrollLeft;
        sc.scrollLeft += v;
        if (sc.scrollLeft !== before) {
          if (!frame) frame = requestAnimationFrame(process);
          edgeLoop = requestAnimationFrame(edgeScroll);
        }
      }
    };

    sc.addEventListener('pointermove', e => {
      if (pending && !drag) {
        if (Math.abs(e.clientX - pending.sx) < 3) return;
        const p = pending; pending = null;
        suppressClick = true;
        beginDrag(p, { clientX: p.sx, pointerId: e.pointerId });
      }
      if (pan) { sc.scrollLeft = pan.s0 - (e.clientX - pan.x0); return; }
      if (band) {
        const rc = sc.querySelector('.ct-canvas').getBoundingClientRect();
        const x = e.clientX - rc.left, y = e.clientY - rc.top;
        Object.assign(band.el.style, { left: Math.min(x, band.x0) + 'px', top: Math.min(y, band.y0) + 'px', width: Math.abs(x - band.x0) + 'px', height: Math.abs(y - band.y0) + 'px' });
        band.x1 = e.clientX; band.y1 = e.clientY;
        return;
      }
      if (!drag) { moveCursor(e); return; }
      lastX = e.clientX;
      mods = { shift: e.shiftKey, alt: e.altKey };
      if (!frame) frame = requestAnimationFrame(process);
      if (!edgeLoop) edgeLoop = requestAnimationFrame(edgeScroll);
    });
    sc.addEventListener('pointerleave', () => { const c = byId('ct-cursor'); if (c) c.hidden = true; });

    // time cursor: UTC and the local time where the crew is at that moment
    const curApt = x => !x ? null : typeof x === 'string' ? R.airport(x) : x;
    const curCode = (x, a) => esc(((a && (a.icao || a.iata)) || (typeof x === 'string' ? x : '') || '').toUpperCase());
    function curLocal(t, x) {
      const a = curApt(x), o = aptOffset(a, t);
      return o == null ? '' : `<b>${hm(t + o)}</b> ${curCode(x, a)}`;
    }
    // where the crew is at time t: { at } on the ground, { from, to } in the air
    function placeAt(t) {
      let at = null;
      for (const r of lastResults) {
        if (!r || !r.complete || !r.legTimes) continue;
        for (const lt of r.legTimes) {
          if (lt.off == null || lt.on == null) continue;
          if (t < lt.off) return { at: at || lt.from };
          if (t <= lt.on) return { from: lt.from, to: lt.to };
          at = lt.to;
        }
      }
      return { at };
    }
    function moveCursor(e) {
      const c = byId('ct-cursor');
      if (!c) return;
      if (!dragOpts.cursor || e.target.closest('.ct-h')) { c.hidden = true; return; }
      const canvas = sc.querySelector('.ct-canvas');
      if (!canvas) return;
      const x = e.clientX - canvas.getBoundingClientRect().left;
      const t = tlStart + x / (tlScale / 60);
      const p = placeAt(t);
      let loc = '';
      if (p.at) loc = curLocal(t, p.at);
      else if (p.from) {
        const a = curLocal(t, p.from), b = curLocal(t, p.to);
        loc = a && b ? `${a} → ${b}` : a || b;
      }
      c.hidden = false;
      c.style.left = x.toFixed(1) + 'px';
      c.firstElementChild.innerHTML = loc
        ? `<span class="cursor-local"><i>Local</i> ${loc}</span><span class="cursor-utc"><i>UTC</i> <b>${hm(t)}</b></span>`
        : `<span class="cursor-utc"><i>UTC</i> <b>${hm(t)}</b></span>`;
    }
    const end = () => {
      pending = null;
      if (pan) { pan = null; sc.classList.remove('is-panning'); return; }
      if (band) {
        const box = band.el.getBoundingClientRect();
        band.el.remove();
        if (box.width > 4 || box.height > 4) {
          sc.querySelectorAll('.ct-leg').forEach(b => {
            const r2 = b.getBoundingClientRect();
            if (r2.right > box.left && r2.left < box.right && r2.bottom > box.top && r2.top < box.bottom) picked.add(pk(+b.dataset.day, +b.dataset.gotoLeg));
          });
          paintPicked();
          suppressClick = true;
        }
        band = null;
        return;
      }
      if (edgeLoop) { cancelAnimationFrame(edgeLoop); edgeLoop = 0; }
      if (!drag) return;
      if (frame) { cancelAnimationFrame(frame); process(); }
      if (hist.undo.length && hist.undo[hist.undo.length - 1] === snap()) { hist.undo.pop(); historyButtons(); }
      const moved = drag.moved;
      drag = null;
      sc.classList.remove('is-dragging');
      tlFitPending = false;
      if (moved) update();
    };
    sc.addEventListener('pointerup', end);
    sc.addEventListener('pointercancel', end);

    sc.addEventListener('keydown', e => {
      const h = e.target.closest('[data-drag]');
      if (!h || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
      e.preventDefault();
      const kind = h.dataset.drag, i = +h.dataset.day, j = +h.dataset.leg || 0;
      tlFocus = h.id;
      pushHistory();
      const step = e.shiftKey ? 30 : dragOpts.step;
      applyTime(kind, i, j, currentAbs(kind, i, j) + (e.key === 'ArrowRight' ? 1 : -1) * step);
    });
    sc.addEventListener('focusout', e => {
      if (!tlRedrawing && !sc.contains(e.relatedTarget)) tlFocus = null;
      if (e.target.tagName === 'INPUT') setTimeout(update, 0);   // redraw once the typed check-in is done
    });
    sc.addEventListener('keydown', e => { if (e.target.tagName === 'INPUT' && e.key === 'Enter') e.target.blur(); });
    sc.addEventListener('dblclick', e => {
      const h = e.target.closest('[data-drag]');
      if (h) { e.preventDefault(); openEditor(h); return; }
      const lgDbl = e.target.closest('[data-goto-leg]');
      if (lgDbl) {
        e.preventDefault();
        closeMenu();
        const i = +lgDbl.dataset.day, j = +lgDbl.dataset.gotoLeg;
        if (reportDay === i && reportLeg === j) closeReport(); else openReport(i, j);
        return;
      }
      const tab = e.target.closest('.ct-tab');
      if (tab && !e.target.closest('input, select, a')) { e.preventDefault(); zoomToDay(+tab.dataset.day); }
    });
    sc.addEventListener('contextmenu', e => {
      const legBtn = e.target.closest('[data-goto-leg]');
      const end = e.target.closest('[data-drag="off"], [data-drag="on"]');
      const tab = e.target.closest('.ct-tab');
      if (legBtn) { e.preventDefault(); legMenu(+legBtn.dataset.day, +legBtn.dataset.gotoLeg, e.clientX, e.clientY); }
      else if (end) { e.preventDefault(); legMenu(+end.dataset.day, +end.dataset.leg, e.clientX, e.clientY); }
      else if (tab) { e.preventDefault(); dayMenu(+tab.dataset.day, e.clientX, e.clientY); }
    });
    // (a press on the flight whose menu is open is left to its click, which closes the menu)
    document.addEventListener('pointerdown', e => { if (!e.target.closest('.ct-menu') && !e.target.closest('.ct-leg.is-menu')) closeMenu(); }, true);
    document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeMenu(); clearPicked(); } });
    document.addEventListener('keydown', e => {
      if (!picked.size || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
      if (e.target.closest('input, select, textarea, [contenteditable], [data-drag]')) return;
      e.preventDefault();
      nudgePicked((e.key === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 1 : 5));
    });
    window.addEventListener('scroll', closeMenu, { passive: true });
    sc.addEventListener('scroll', () => { syncOverview(); closeMenu(); }, { passive: true });
    // overview: click or drag to move the view
    const ov = byId('ctl-overview');
    if (ov) {
      let ovDrag = false;
      const jump = e => {
        const rect = ov.getBoundingClientRect();
        const f = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
        sc.scrollLeft = f * sc.scrollWidth - sc.clientWidth / 2;
      };
      ov.addEventListener('pointerdown', e => { ovDrag = true; ov.setPointerCapture(e.pointerId); jump(e); });
      ov.addEventListener('pointermove', e => { if (ovDrag) jump(e); });
      ov.addEventListener('pointerup', () => { ovDrag = false; });
      ov.addEventListener('pointercancel', () => { ovDrag = false; });
    }
    // Ctrl + scroll zooms around the pointer
    let wheelAt = 0;
    sc.addEventListener('wheel', e => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const now = performance.now();
      if (now - wheelAt < 110) return;
      wheelAt = now;
      const k = TL_SCALES.indexOf(tlScale) + (e.deltaY < 0 ? 1 : -1);
      const ns = TL_SCALES[Math.max(0, Math.min(TL_SCALES.length - 1, k))];
      if (ns === tlScale) return;
      const xIn = e.clientX - sc.getBoundingClientRect().left;
      const tUnder = tlStart + (sc.scrollLeft + xIn) / (tlScale / 60);
      tlScale = ns;
      update();
      sc.scrollLeft = (tUnder - tlStart) * (tlScale / 60) - xIn;
    }, { passive: false });
    // linking: the lane under the pointer (or clicked) highlights its day card
    sc.addEventListener('pointerover', e => { const g = e.target.closest('.ct-g'); if (g && !drag) setActiveDay(+g.dataset.lane, false); });
    // quick summary when the mouse rests on a day tab
    sc.addEventListener('pointerover', e => {
      if (e.pointerType !== 'mouse' || drag || pending) return;
      const tab = e.target.closest('.ct-tab');
      if (tab) schedulePeek(tab);
    });
    sc.addEventListener('pointerout', e => {
      const tab = e.target.closest('.ct-tab');
      if (tab && !(e.relatedTarget && (tab.contains(e.relatedTarget) || e.relatedTarget.closest('.ct-peek')))) hidePeekSoon();
    });
    sc.addEventListener('pointerdown', hidePeek, true);
    sc.addEventListener('scroll', hidePeek, { passive: true });
    sc.addEventListener('click', e => {
      if (suppressClick) { suppressClick = false; e.preventDefault(); return; }
      const coBtn = e.target.closest('[data-co-edit]');
      if (coBtn) {
        e.preventDefault(); closeMenu();
        const h = byId(`h-co-${coBtn.dataset.day}`);
        if (h) openEditor(h, coBtn);
        return;
      }
      const repBtn = e.target.closest('[data-rep-edit]');
      if (repBtn) {
        // click the report bar to type the check-in (or pick a report length)
        e.preventDefault(); closeMenu();
        const h = byId(`h-${repBtn.dataset.repEdit}-${repBtn.dataset.day}`);
        if (h) openEditor(h, repBtn);
        return;
      }
      const tabEl = e.target.closest('.ct-tab');
      if (tabEl && !e.target.closest('input, select, button, label')) {
        // a click on the day tab (or its "Day n") opens or closes its full report under the lane
        e.preventDefault(); hidePeek(); closeMenu();
        const d = +tabEl.dataset.day;
        if (reportDay === d && reportLeg == null) closeReport(); else openReport(d, null);
        return;
      }
      const legBtn = e.target.closest('[data-goto-leg]');
      if (!legBtn) return;
      const i = +legBtn.dataset.day, j = +legBtn.dataset.gotoLeg;
      // a click opens the flight's dropdown (type, split, screenshot, open day); a 2nd click closes it
      if (menuLeg && menuLeg.i === i && menuLeg.j === j) { closeMenu(); return; }
      const rc = legBtn.getBoundingClientRect();
      legMenu(i, j, e.clientX > 0 ? Math.max(rc.left, e.clientX - 24) : rc.left, rc.bottom + 6, rc.top);
    }, true);

    // toolbar: options, snap step, undo / redo
    const tools = document.querySelector('.chain-tl');
    const paintTools = () => {
      document.querySelectorAll('[data-dragopt]').forEach(cb => { cb.checked = !!dragOpts[cb.dataset.dragopt]; });
      document.querySelectorAll('[data-step]').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.step === dragOpts.step)));
      const host = document.querySelector('.chain-tl');
      if (host) { host.dataset.optLeg = dragOpts.leg; host.dataset.optDuty = dragOpts.duty; }
    };
    if (tools) {
      tools.addEventListener('change', e => {
        const cb = e.target.closest('[data-dragopt]');
        if (!cb) return;
        dragOpts[cb.dataset.dragopt] = cb.checked;
        saveDragOpts(); paintTools();
      });
      tools.addEventListener('click', e => {
        const b = e.target.closest('[data-step]');
        if (b) { dragOpts.step = +b.dataset.step; saveDragOpts(); paintTools(); }
        if (e.target.closest('#btn-undo')) undo();
        if (e.target.closest('#btn-redo')) redo();
      });
    }
    document.addEventListener('keydown', e => {
      if (!(e.ctrlKey || e.metaKey) || e.target.closest('input, select, textarea')) return;
      const k = e.key.toLowerCase();
      if (k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
      else if ((k === 'z' && e.shiftKey) || k === 'y') { e.preventDefault(); redo(); }
    });
    paintTools();
    historyButtons();
  }

  const byId = id => document.getElementById(id);
  // Night / day mode: Auto follows the computer, Night and Day are kept in the browser
  function initTheme() {
    const btn = byId('btn-theme');
    if (!btn) return;
    const order = ['auto', 'dark', 'light'];
    const names = { auto: 'Auto', dark: 'Night', light: 'Day' };
    const icons = { auto: '◐', dark: '☾', light: '☀' };
    let mode = 'auto';
    try { const t = localStorage.getItem('dutychain.theme'); if (order.includes(t)) mode = t; } catch (e) {}
    const paint = () => {
      if (mode === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = mode;
      byId('theme-label').textContent = names[mode];
      byId('theme-ico').textContent = icons[mode];
      btn.setAttribute('aria-label', 'Colour mode: ' + names[mode] + '. Click to change.');
    };
    btn.addEventListener('click', () => {
      mode = order[(order.indexOf(mode) + 1) % order.length];
      try { localStorage.setItem('dutychain.theme', mode); } catch (e) {}
      paint();
    });
    paint();
  }
  initTheme();
  // What a check-in box shows: the locked value for Ferry/PAX/Positioning, otherwise what was typed
  const ciShown = (day, r) => String(day.ci || '').trim() ? day.ci : (r && (r.ciLocked || r.ciExtra) && r.ci != null ? hm(r.ci) : '');
  // Output boxes are looked up once and remembered (searching the page every time was the main cost)
  let outCache = new Map();
  const forgetOuts = () => { outCache = new Map(); };
  function outEl(key) {
    let el = outCache.get(key);
    if (el === undefined || (el && !el.isConnected)) {
      el = document.querySelector(`[data-out="${key}"]`);
      outCache.set(key, el);
    }
    return el;
  }
  const lastOut = new WeakMap();   // what was last written, so unchanged boxes are skipped without reading the page
  const setOut = (key, html) => {
    const el = outEl(key);
    if (el && lastOut.get(el) !== html) { el.innerHTML = html; lastOut.set(el, html); }
  };
  // Show a calculated value as a placeholder; typed values always win
  function setCalc(el, abs, isAuto, dateAbs) {
    if (!el) return;
    el.classList.toggle('est', !!isAuto);
    const shift = abs != null ? dayShift(abs, dateAbs) : 0;
    el.placeholder = isAuto && abs != null ? hm(abs) + (shift ? (shift > 0 ? ' +' : ' ') + shift : '') : 'HH:MM';
  }

  // Recalculate and refresh every output without touching what is being typed
  function update() {
    const prevLob = lastResults.map(r => r && r.lob);
    const prevEci = lastResults.map(r => r && r.eci);
    const results = R.computeChain(state.days, estOf());
    lastResults = results;
    if (quiet) {
      // trial moves keep the latest on-block values from before, so they are not lost mid-drag
      if (prevLob.length === results.length) results.forEach((r, i) => { r.lob = prevLob[i]; r.eci = prevEci[i]; });
      return;
    }
    // a day's latest on-block depends only on that day and the next check-in,
    // so while dragging only the dragged day and the one before it are worked out again
    const est = estOf();
    results.forEach((r, i) => {
      const keep = drag && i !== drag.i && i !== drag.i - 1 && prevLob.length === results.length && prevLob[i] !== undefined;
      r.lob = keep ? prevLob[i] : r.complete ? R.latestOnBlocks(state.days, i, est) : null;
      // earliest check-in depends on this day, the one before it (rest before) and the next check-in (rest after)
      const keepE = drag && i !== drag.i && i !== drag.i + 1 && i !== drag.i - 1 && prevEci.length === results.length && prevEci[i] !== undefined;
      r.eci = keepE ? prevEci[i] : r.complete ? R.earliestCheckIns(state.days, i, est) : null;
    });
    renderChainTimeline(results);
    results.forEach((r, i) => {
      const day = state.days[i];
      const isLast = i === results.length - 1;
      syncVal(byId(`d${i}-date`), day.date);
      day.legs.forEach((l, j) => { syncVal(byId(`d${i}-l${j}-off`), l.off); syncVal(byId(`d${i}-l${j}-on`), l.on); });
      const tci = byId(`tci-${i}`);
      if (tci) syncVal(tci, ciShown(day, r));
      setOut(`route-${i}`, routeHTML(day));
      setOut(`head-${i}`, headHTML(r));
      setOut(`calc-${i}`, calcHTML(r));
      setOut(`summary-${i}`, summaryLineHTML(r));
      setCalc(byId(`d${i}-ci`), r.ci, r.ciAuto && !r.ciLocked, r.dateAbs);
      setOut(`cilock-${i}`, r.ciExtra
        ? `${signed(r.ciExtra)} ${r.ciExtra > 0 ? 'extra report' : 'shorter report'} <button type="button" class="link-btn reset-ci" data-act="ci-reset" data-day="${i}" title="Back to the standard report time">Reset</button>`
        : r.ciCustom
        ? `custom · report ${dur(r.report)} <button type="button" class="link-btn reset-ci" data-act="ci-reset" data-day="${i}" title="Back to the standard report time">Reset</button>`
        : r.ciLocked ? `<svg class="lock-ico" viewBox="0 0 12 14" aria-hidden="true"><rect x="1.5" y="6" width="9" height="7" rx="1.5"/><path d="M3.5 6V4.2a2.5 2.5 0 0 1 5 0V6"/></svg> leg 1 − ${dur(R.depOffset(day.legs[0].type))}` : '');
      const ciEl = byId(`d${i}-ci`);
      if (ciEl) {
        ciEl.classList.toggle('locked', !!r.ciLocked && !r.ciCustom);
        ciEl.classList.toggle('custom', !!r.ciCustom);
        ciEl.title = r.ciExtra ? `Standard report ${dur(R.depOffset(day.legs[0].type))} ${signed(r.ciExtra)}. The check-in moves with the departure.`
          : r.ciCustom ? 'Custom check-in. The departure stays where it is.'
          : r.ciLocked ? `Locked to leg 1 off-block − ${dur(R.depOffset(day.legs[0].type))} (${day.legs[0].type}). Type an earlier time for a longer check-in.` : '';
      }

      // the scheduled check-in mirrors the next day's check-in
      const nextEl = byId(`d${i}-nextci`);
      if (nextEl && !isLast) {
        const nextR = results[i + 1];
        syncVal(nextEl, ciShown(state.days[i + 1], nextR));
        setCalc(nextEl, nextR.ci, nextR.ciAuto && !nextR.ciLocked, r.dateAbs);
      }


      const hint = (abs, apt) => viewTz === 'utc' || abs == null ? '' : `= ${vtz(abs, r, apt)}`;
      setOut(`tzh-${i}-ci`, hint(r.ci, firstDep(r)));
      setOut(`tzh-${i}-ci2`, r.split && r.split.ci2 != null ? hint(r.split.ci2, arrApt(r, r.split.k)) : '');
      // check-out: blank shows the normal check-out; a later time is a late check-out
      const coEl = byId(`d${i}-co`);
      if (coEl) {
        syncVal(coEl, day.checkout || '');
        setCalc(coEl, r.co, !String(day.checkout || '').trim(), r.dateAbs);
        coEl.classList.toggle('late', r.lateCheckout > 0);
      }
      setOut(`tzh-${i}-co`, r.co != null ? hint(r.co, lastArr(r)) : '');
      setOut(`colate-${i}`, r.lateCheckout > 0
        ? `<span class="co-late${r.coOps ? ' ops' : ''}">late +${dur(r.lateCheckout)} · ${r.coOps ? 'full CP from late C/O' : `CP −${dur(r.cpCut || 0)}`}</span> <button type="button" class="link-btn reset-ci" data-act="co-reset" data-day="${i}" title="Back to the normal check-out">Reset</button>`
        : '');
      const opsWrap = byId(`d${i}-coops-wrap`);
      if (opsWrap) {
        opsWrap.hidden = !(r.lateCheckout > 0);   // only asked when there is a late check-out
        opsWrap.classList.toggle('on', !!r.coOps);
      }
      const opsCb = byId(`d${i}-coops`);
      if (opsCb) opsCb.checked = !!day.checkoutMandatory;
      (r.legTimes || []).forEach((t, j) => {
        const l = day.legs[j];
        setOut(`tzh-${i}-${j}-off`, hint(t.off, t.from));
        setOut(`tzh-${i}-${j}-on`, hint(t.on, t.to));
        setCalc(byId(`d${i}-l${j}-off`), t.off, t.offAuto, r.dateAbs);
        setCalc(byId(`d${i}-l${j}-on`), t.on, t.onAuto, r.dateAbs);
        setOut(`block-${i}-${j}`, t.block != null ? dur(t.block) + (t.onAuto ? ' <span class="auto-tag">est</span>' : '') : dash);
        const lh = byId(`lh-${i}-${j}`);
        if (lh) {
          const g = j > 0 ? t.ground : null;
          lh.dataset.turn = g != null ? dur(g) : '';
          lh.dataset.turnState = g != null && g < 0 ? 'bad' : '';
        }
        setOut(`lroute-${i}-${j}`, `${esc((l.from || '····').toUpperCase())} → ${esc((l.to || '····').toUpperCase())}`);
        setOut(`dist-${i}-${j}`, t.nm != null ? Math.round(t.nm).toLocaleString('en-GB') + ' nm' : dash);
        if (j === 0) {
          const before = t.off != null && r.ci != null ? t.off - r.ci : null;
          setOut(`ground-${i}-0`, before == null ? dash :
            `<span class="${before < 0 ? 'tone-bad' : ''}">${dur(before)}</span> <span class="muted">${r.ciCustom ? 'custom report' : 'report'}</span>${r.ciLocked && !r.ciCustom ? ' <svg class="lock-ico" viewBox="0 0 12 14" aria-hidden="true"><rect x="1.5" y="6" width="9" height="7" rx="1.5"/><path d="M3.5 6V4.2a2.5 2.5 0 0 1 5 0V6"/></svg>' : ''}`);
        } else {
          const tEl = byId(`d${i}-l${j}-turn`);
          if (tEl) {
            syncVal(tEl, l.turn || '');
            const typedOff = Number.isFinite(R.parseHM(l.off));
            tEl.classList.toggle('est', !l.turn);
            tEl.placeholder = t.ground != null ? dur(t.ground) : dur(state.est.turnaround);
            tEl.title = typedOff ? 'The typed off-block sets this turnaround. Clear the off-block to set the turnaround here.' : 'Turnaround before this leg. Blank = standard turnaround.';
          }
        }
        ['from', 'to'].forEach(f => {
          const code = (l[f] || '').trim();
          const apt = t[f];
          setOut(`apt-${i}-${j}-${f}`, apt ? esc(apt.city || apt.name) : code ? '<span class="tone-watch">Not found</span>' : '');
          const inp = byId(`d${i}-l${j}-${f}`);
          if (inp) { inp.classList.toggle('unknown', !!code && !apt); inp.title = apt ? `${apt.name} · winter UTC${apt.std >= 0 ? '+' : ''}${apt.std}` : ''; }
        });
      });

      day.legs.forEach((l, j) => {
        const t = r.legTimes ? r.legTimes[j] : null;
        ['from', 'to', 'type'].forEach(f => { syncVal(byId(`t${i}-l${j}-${f}`), l[f]); syncVal(byId(`d${i}-l${j}-${f}`), l[f]); });
        ['off', 'on'].forEach(f => {
          const el = byId(`t${i}-l${j}-${f}`);
          syncVal(el, l[f]);
          if (t) setCalc(el, t[f], t[f + 'Auto'], r.dateAbs);
        });
        ['from', 'to'].forEach(f => {
          const el = byId(`t${i}-l${j}-${f}`);
          if (!el) return;
          const code = (l[f] || '').trim(), apt = t ? t[f] : null;
          el.classList.toggle('unknown', !!code && !apt);
          el.title = apt ? `${apt.name}${apt.city ? ', ' + apt.city : ''}` : code ? 'Airport not found' : '';
        });
        setOut(`tblk-${i}-${j}`, t && t.block != null ? dur(t.block) + (t.onAuto ? ' <span class="auto-tag">est</span>' : '') : '');
      });
      setOut(`notes-${i}`, r.errors.map(e => `<li class="err">${esc(e)}</li>`).join('') + (r.alerts || []).map(a => `<li class="err">${esc(a)}</li>`).join('') + r.warnings.map(w => `<li class="warn">${esc(w)}</li>`).join(''));
      const sp = r.split;
      const ci2El = byId(`d${i}-ci2`);
      if (ci2El) {
        const shownCi2 = String(day.ci2 || '').trim() ? day.ci2 : sp && sp.locked && sp.ci2 != null ? hm(sp.ci2) : '';
        syncVal(ci2El, shownCi2);
        setCalc(ci2El, sp ? sp.ci2 : null, !!(sp && sp.ci2Auto), r.dateAbs);
        ci2El.classList.toggle('locked', !!(sp && sp.locked && !sp.ci2Custom));
        ci2El.classList.toggle('custom', !!(sp && sp.ci2Custom));
      }
      setOut(`extrest-${i}`, r.complete && r.ext ? `${r.extRestAuto ? 'now ' : ''}+${dur(r.extRestAdd)}${r.extRestAuto ? ': ' + esc(r.extRestWhy) : ''}` : '');
      const leg2 = sp ? day.legs[sp.k + 1] : null;
      setOut(`ci2lock-${i}`, !sp || sp.ci2 == null ? ''
        : sp.ci2Custom ? `custom · report ${dur(sp.report)} <button type="button" class="link-btn reset-ci" data-act="ci2-reset" data-day="${i}" title="Back to the standard report time">Reset</button>`
        : sp.locked ? `${LOCK_SVG} leg ${sp.k + 2} − ${dur(R.REF.Split_Report2)}`
        : sp.ci2Auto ? 'est.' : `report ${dur(sp.report)}`);
      day.legs.forEach((l, j) => {
        const lh = byId(`lh-${i}-${j}`);
        if (lh) lh.classList.toggle('is-sel', reportDay === i && reportLeg === j);
        if (lh) lh.dataset.split = sp && sp.gap != null && j === sp.k + 1 ? (r.splitValid ? `${r.breakType} ${dur(sp.gap)}` : `Break ${dur(sp.gap)} ✕`) : '';
        if (lh) lh.classList.toggle('split-bad', !!(sp && j === sp.k + 1 && !r.splitValid));
      });
      if (!isLast) setOut(`rest-${i}`, restHTML(r, day));
    });
    // Chain table + keep every copy of the same value in step
    results.forEach((r, i) => {
      const day = state.days[i];
      const lastJ = day.legs.length - 1;
      const lastLeg = day.legs[lastJ];
      const lt = r.legTimes ? r.legTimes[lastJ] : null;
      COLS.forEach(c => { if (!TABLE_INPUTS[c.k]) setOut(`sum-${i}-${c.k}`, cell(c.k, r)); });
      const tCi = byId(`t${i}-ci`), tOn = byId(`t${i}-on`), tSec = byId(`t${i}-sectors`);
      syncVal(tCi, ciShown(day, r)); setCalc(tCi, r.ci, r.ciAuto && !r.ciLocked, r.dateAbs);
      if (tCi) { tCi.classList.toggle('locked', !!r.ciLocked && !r.ciCustom); tCi.classList.toggle('custom', !!r.ciCustom); }
      syncVal(tOn, lastLeg ? lastLeg.on : ''); setCalc(tOn, lt ? lt.on : null, lt ? lt.onAuto : false, r.dateAbs);
      [tSec, byId(`d${i}-sectors`)].forEach(el => {
        if (!el) return;
        syncVal(el, day.sectors);
        el.classList.toggle('est', !String(day.sectors || '').trim());
        el.placeholder = String(r.sectorsAuto != null ? r.sectorsAuto : day.legs.filter(l => l.type !== 'Positioning').length);
        el.title = 'Blank = legs without Positioning' + (r.posLegs ? ` (${r.posLegs} Positioning not counted)` : '') + '. Type a number to override.';
      });
      // inputs that live in both the table and the card
      syncVal(byId(`t${i}-wocltz`), day.woclTz || 'AUTO');
      syncVal(byId(`d${i}-wocltz`), day.woclTz || 'AUTO');
      ['t', 'd'].forEach(p => { const cb = byId(`${p}${i}-hb`); if (cb) cb.checked = !!day.hb; });
      const depSel = byId(`t${i}-deptype`);
      if (depSel) { syncVal(depSel, nextDepType(i)); depSel.dataset.type = nextDepType(i); }
      syncVal(byId(`d${i}-nexttype`), day.nextType || 'PAX');
      const nci = byId(`t${i}-nextci`);
      if (nci) {
        const nr = results[i + 1];
        if (nr) { syncVal(nci, ciShown(state.days[i + 1], nr)); setCalc(nci, nr.ci, nr.ciAuto && !nr.ciLocked, r.dateAbs); }
        else { syncVal(nci, day.nextCi || ''); nci.classList.remove('est'); nci.placeholder = 'HH:MM'; }
      }
      syncVal(byId(`d${i}-ci`), ciShown(day, r));
      if (i > 0) syncVal(byId(`d${i - 1}-nextci`), ciShown(day, r));
      if (lastLeg) syncVal(byId(`d${i}-l${lastJ}-on`), lastLeg.on);
    });

    renderViolations(results);
    renderTabs();
    renderReportBar();
    document.querySelectorAll('#summary-table tr[data-row]').forEach(tr => tr.classList.toggle('is-open', +tr.dataset.row === reportDay));
    const done = results.filter(r => r.complete);
    const worst = done.reduce((w, r) => SEVERITY(r.status) > SEVERITY(w) ? r.status : w, done.length ? 'OK' : null);
    const dates = state.days.map(d => d.date).filter(Boolean).sort();
    const fmtDate = iso => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
    const legsCount = state.days.reduce((n, d) => n + d.legs.length, 0);
    $('#chain-summary').innerHTML = `
      <span>${state.days.length} ${state.days.length === 1 ? 'duty' : 'duties'} · ${legsCount} ${legsCount === 1 ? 'leg' : 'legs'}</span>
      ${dates.length ? `<span>${fmtDate(dates[0])}${dates.length > 1 ? ' – ' + fmtDate(dates[dates.length - 1]) : ''}</span>` : ''}
      ${worst ? `<span class="pill ${statusTone(worst)}">Chain: ${esc(worst)}</span>` : ''}`;
  }

  /* ---------- violations panel (right side): every limit broken in the chain, then what to watch ---------- */
  // Each item: { sev: 'bad' | 'watch', i: day, j: leg or null, what: short name, text: detail }
  function collectViolations(results) {
    const out = [];
    const W = R.REF.Watch_Threshold;
    results.forEach((r, i) => {
      const day = state.days[i];
      const add = (sev, what, text, j) => out.push({ sev, i, j: j == null ? null : j, what, text });
      r.errors.forEach(e => add('bad', 'Input', e));
      (r.alerts || []).forEach(a => add('bad', /too short/.test(a) ? 'Split break too short' : 'Split duty', a, r.split ? r.split.k + 1 : null));
      if (!r.complete) {
        r.warnings.forEach(w => add('watch', 'Incomplete', w));
        return;
      }
      if (r.fdp > r.maxFdp) add('bad', 'Max FDP exceeded', `FDP ${dur(r.fdp)} against Max FDP ${dur(r.maxFdp)}: over by ${dur(r.fdp - r.maxFdp)}.`);
      if (r.splitValid && r.dpMargin < 0) add('bad', 'Max DP exceeded', `${r.breakType} duty: duty period ${dur(r.duty)} against Max DP ${dur(r.maxDp)}: over by ${dur(-r.dpMargin)}.`);
      if (r.sectorsOver) add('bad', 'Too many legs (extension)',
        `${r.sectors} legs on an extended FDP with ${dur(r.woclOverlap)} WOCL overlap: max ${r.sectorLimit} (${R.REF.Ext_MaxSectors} without WOCL, ${R.REF.Ext_MaxSectors_WOCL} up to ${dur(R.REF.Ext_WOCL_Limit)}, ${R.REF.Ext_MaxSectors_WOCL2} above).`);
      if (r.splitLegsOver) add('bad', 'Too many legs after the break',
        `${r.legsAfterBreak} legs after the ${r.breakType.toLowerCase()} (Positioning not counted): max ${R.REF.Split_MaxLegsAfter}.`, r.split.k + 1);
      if (r.buffer != null && r.buffer < 0) {
        const place = ((day.legs[day.legs.length - 1] || {}).to || '').toUpperCase();
        add('bad', 'Minimum rest short', `Rest${place ? ' at ' + place : ''} after Day ${i + 1}: ${dur(r.restAvailable)} available, ${dur(r.eciApplied - r.co)} required${r.cp ? ' (incl. ' + dur(r.cp) + ' CP)' : ''}. Short by ${dur(-r.buffer)}.`);
      }
      r.legTimes.forEach((t, j) => {
        if (j > 0 && t.ground != null && t.ground < 0) add('bad', 'Legs overlap', `Leg ${j + 1} departs ${dur(-t.ground)} before leg ${j} lands.`, j);
      });
      // things to watch
      if (r.fdp <= r.maxFdp && r.margin < W) add('watch', 'FDP margin', `Only ${dur(r.margin)} left to Max FDP (${dur(r.maxFdp)}).`);
      if (r.splitValid && r.dpMargin >= 0 && r.dpMargin < W) add('watch', 'DP margin', `Only ${dur(r.dpMargin)} left to Max DP (${dur(r.maxDp)}).`);
      if (r.buffer != null && r.buffer >= 0 && r.buffer < W) add('watch', 'Rest buffer', `Only ${dur(r.buffer)} more than the required rest after Day ${i + 1}.`);
      r.warnings.filter(w => /check-in is after leg \d+ off-block/i.test(w)).forEach(w => add('bad', 'Check-in after departure', w));
      r.warnings.filter(w => !/check-in is after leg \d+ off-block/i.test(w)).forEach(w => add('watch', /Report time|report time/.test(w) ? 'Short report' : /departs .* but leg/.test(w) ? 'Route gap' : /not found/.test(w) ? 'Airport' : 'Check', w));
    });
    return out;
  }
  let violLast = '';
  function renderViolations(results) {
    const list = byId('viol-list'), count = byId('viol-count');
    if (!list) return;
    const items = collectViolations(results);
    const bad = items.filter(v => v.sev === 'bad'), watch = items.filter(v => v.sev === 'watch');
    const item = v => `<li><button type="button" class="viol-item ${v.sev}" data-act="viol-go" data-day="${v.i}"${v.j != null ? ` data-leg="${v.j}"` : ''}>
        <span class="viol-where">Day ${v.i + 1}${v.j != null ? ' · Leg ' + (v.j + 1) : ''}</span>
        <b>${esc(v.what)}</b><span class="viol-text">${esc(v.text)}</span></button></li>`;
    const html = (bad.length
      ? `<ul class="viol-ul">${bad.map(item).join('')}</ul>`
      : `<p class="viol-none"><span class="pill tone-ok">No violations</span></p>`) +
      (watch.length ? `<h3 class="viol-sub">Watch <span>${watch.length}</span></h3><ul class="viol-ul">${watch.map(item).join('')}</ul>` : '');
    if (html !== violLast) { list.innerHTML = html; violLast = html; }
    if (count) {
      count.textContent = bad.length ? String(bad.length) : '';
      count.className = 'viol-count' + (bad.length ? ' bad' : '');
    }
    const aside = byId('viol');
    if (aside) aside.dataset.state = bad.length ? 'bad' : watch.length ? 'watch' : 'ok';
  }

  /* ---------- events ---------- */
  const TIME_FIELDS = ['off', 'on', 'ci', 'ci2', 'checkout', 'nextCi', 'lastOn', 'turn'];

  // Check-in typed anywhere (day card, chain table, timeline, previous day's "next check-in").
  // For a locked departure type it moves leg 1's off-block instead.
  // On Ferry, PAX and Positioning an earlier check-in is kept as an *extra report* (minutes before
  // the standard report time), so it moves with the departure instead of staying at a fixed clock time.
  function setCheckIn(i, val) {
    const day = state.days[i];
    const l0 = day.legs[0];
    const t = R.parseHM(val);
    if (String(val == null ? '' : val).trim() === '') { day.ci = ''; day.ciExtra = ''; return; }
    if (l0 && R.isLockedType(l0.type) && Number.isFinite(t)) {
      // keep the departure where it is
      const res = lastResults[i];
      const off0 = res && res.legTimes && res.legTimes[0] ? res.legTimes[0].off : null;
      if (!Number.isFinite(R.parseHM(l0.off)) && off0 != null) {
        l0.off = hm(off0);
        day.date = new Date(Math.floor(off0 / R.DAY) * R.DAY * 60000).toISOString().slice(0, 10);
      }
      const offT = R.parseHM(l0.off);
      if (!Number.isFinite(offT)) { day.ci = val; return; }
      const std = R.mod(offT - R.depOffset(l0.type));
      const extra = R.clockDiff(std, t);   // > 0: earlier than the standard report
      day.ci = '';
      day.ciExtra = extra ? extra : '';    // the standard time means "locked" again
    } else {
      day.ci = val;
      if (Number.isFinite(t)) day.ciExtra = '';
    }
  }
  // Extra report from a menu: +minutes before the standard report time (0 = back to standard)
  function setExtraReport(i, min) {
    const day = state.days[i], res = lastResults[i];
    const l0 = day.legs[0];
    if (!l0) return;
    if (!Number.isFinite(R.parseHM(l0.off)) && res && res.legTimes && res.legTimes[0] && res.legTimes[0].off != null) {
      const off0 = res.legTimes[0].off;
      l0.off = hm(off0);
      day.date = new Date(Math.floor(off0 / R.DAY) * R.DAY * 60000).toISOString().slice(0, 10);
    }
    day.ci = '';
    day.ciExtra = min ? min : '';
  }

  // 2nd check-in of a split duty. A typed time keeps the departure where it is.
  function setCheckIn2(i, val) {
    const day = state.days[i], r = lastResults[i], sp = r && r.split;
    const t = R.parseHM(val);
    if (sp && Number.isFinite(t) && r.legTimes && r.legTimes[sp.k + 1] && r.legTimes[sp.k + 1].off != null && r.legTimes[sp.k].on != null) {
      const lg = day.legs[sp.k + 1], off = r.legTimes[sp.k + 1].off;
      if (!Number.isFinite(R.parseHM(lg.off)) && !Number.isFinite(R.parseHM(lg.turn))) lg.turn = dur(off - r.legTimes[sp.k].on);
      if (sp.locked && t === R.mod(off - R.REF.Split_Report2)) { day.ci2 = ''; return; }   // the standard time = locked again
    }
    day.ci2 = val;
  }

  function onField(e) {
    const el = e.target;
    if (el.dataset.col) {
      el.checked ? shown.add(el.dataset.col) : shown.delete(el.dataset.col);
      document.querySelectorAll(`[data-col="${el.dataset.col}"]`).forEach(cb => { cb.checked = el.checked; });
      saveJSON(COLS_KEY, [...shown]);
      renderSummary();
      update();
      return;
    }
    if (el.dataset.est) {
      const v = el.dataset.est === 'speedKt' ? Number(el.value) : R.parseHM(el.value);
      const ok = Number.isFinite(v) && v > 0;
      el.classList.toggle('invalid', !ok && el.value.trim() !== '');
      if (ok) { state.est[el.dataset.est] = v; save(); update(); }
      return;
    }
    const f = el.dataset.field;
    if (!f) return;
    const i = +el.dataset.day;
    const day = state.days[i];
    const val = el.type === 'checkbox' ? el.checked : el.value;
    if (TIME_FIELDS.includes(f)) el.classList.toggle('invalid', Number.isNaN(R.parseHM(val)));

    if (f === 'nextCi' && i < state.days.length - 1) {
      // scheduled check-in of the next duty = that day's check-in
      setCheckIn(i + 1, val);
    } else if (f === 'nextType' && i < state.days.length - 1) {
      // departure type of the next duty = that day's leg 1 type
      pushHistory();
      const l0 = state.days[i + 1].legs[0];
      if (l0) l0.type = val;
      save();
      renderChain();
      return;
    } else if (f === 'lastOn') {
      // chain table "On block" = the last leg's on-block
      if (day.legs.length) day.legs[day.legs.length - 1].on = val;
    } else if (f === 'sectors') {
      const t = String(val).trim();
      el.classList.toggle('invalid', t !== '' && !(Number.isInteger(Number(t)) && Number(t) > 0));
      day.sectors = t;
    } else if (f === 'turn') {
      // a typed turnaround replaces a typed off-block for that leg
      const lg = day.legs[+el.dataset.leg];
      lg.turn = val;
      if (String(val).trim() !== '') lg.off = '';
    } else if (el.dataset.leg != null) {
      day.legs[+el.dataset.leg][f] = val;
    } else if (f === 'ci') {
      setCheckIn(i, val);
    } else if (f === 'ci2') {
      setCheckIn2(i, val);
    } else if (f === 'dutyType' || f === 'breakAfter') {
      pushHistory();
      if (f === 'dutyType') {
        day.dutyType = val;
        day.ext = val === 'ext';
        if (val === 'split') {
          // put the break at the longest turnaround
          const lt = (lastResults[i] && lastResults[i].legTimes) || [];
          let best = 0, bestG = -Infinity;
          lt.forEach((t, j) => { if (j > 0 && t.ground != null && t.ground > bestG) { bestG = t.ground; best = j - 1; } });
          day.breakAfter = best;
        }
      } else {
        day.breakAfter = +val;
      }
      day.ci2 = '';
      save();
      renderChain();
      if (day.dutyType === 'split') promptSplitIfShort(i);
      if (f === 'dutyType' && val === 'ext') promptExtRest(i);
      return;
    } else {
      day[f] = val;
    }
    save();
    if (f === 'type') { renderChain(); return; }
    update();
  }

  // Tidy "0930" into "09:30" once a time field is left
  function onBlur(e) {
    const el = e.target;
    const isTime = TIME_FIELDS.includes(el.dataset.field) || el.dataset.est === 'allowance' || el.dataset.est === 'turnaround';
    if (!isTime) return;
    const t = R.parseHM(el.value);
    if (Number.isFinite(t) && el.value !== hm(t)) {
      el.value = hm(t);
      onField({ target: el });
    }
  }

  /* ---------- chain tabs ---------- */
  const tabHist = new Map();   // undo / redo per tab (for this visit only)
  const blankChain = () => ({ est: Object.assign({}, state.est || estDefaults()), ci2Mode: state.ci2Mode, tzAuto: true,
    days: [{ ...dutyDefaults(), date: todayIso(), legs: [leg('PAX', '', '')] }] });
  // "7 – 9 Nov · EDDB → EDDB"
  function tabLabel(st) {
    const ds = st.days.map(d => d.date).filter(Boolean).sort();
    const f = iso => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
    const dates = !ds.length ? 'No date' : ds[0] === ds[ds.length - 1] ? f(ds[0]) : `${f(ds[0])} – ${f(ds[ds.length - 1])}`;
    const lastDay = st.days[st.days.length - 1];
    const first = ((st.days[0].legs[0] || {}).from || '').toUpperCase();
    const last = ((lastDay.legs[lastDay.legs.length - 1] || {}).to || '').toUpperCase();
    return dates + (first || last ? ` · ${first || '····'} → ${last || '····'}` : '');
  }
  let tabsLast = '';
  function renderTabs() {
    const nav = byId('chain-tabs');
    if (!nav) return;
    const html = tabs.list.map((t, k) => `<span class="ctab${k === tabs.active ? ' is-on' : ''}">
        <button type="button" class="ctab-btn" data-act="tab-go" data-tab="${k}" aria-pressed="${k === tabs.active}">${esc(tabLabel(t.state))}</button>
        <button type="button" class="ctab-x" data-act="tab-close" data-tab="${k}" aria-label="Close this chain" title="Close this chain">×</button></span>`).join('') +
      `<button type="button" class="ctab-add" data-act="tab-new" title="New empty chain in a new tab" aria-label="New chain in a new tab">+</button>`;
    nav.hidden = tabs.list.length < 2;
    if (html !== tabsLast) { nav.innerHTML = html; tabsLast = html; }
  }
  function switchTab(k) {
    if (k === tabs.active || !tabs.list[k]) return;
    save();
    tabHist.set(tabs.list[tabs.active].id, { undo: hist.undo, redo: hist.redo });
    tabs.active = k;
    state = tabs.list[k].state;
    const h = tabHist.get(tabs.list[k].id) || { undo: [], redo: [] };
    hist.undo = h.undo; hist.redo = h.redo;
    historyButtons();
    closeMenu();
    reportDay = null; reportLeg = null; activeDay = null; tlFitPending = true;
    save();
    renderChain();
    renderTabs();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  function newTab(st) {
    const id = tabs.list.reduce((m, t) => Math.max(m, t.id || 0), 0) + 1;
    tabs.list.push({ id, state: normalize(st) });
    switchTab(tabs.list.length - 1);
    toast('New tab. The previous chain is kept in its own tab.', { tone: 'ok' });
  }
  function closeTab(k) {
    if (tabs.list.length < 2 || !tabs.list[k]) return;
    const gone = tabs.list[k], name = tabLabel(gone.state);
    if (k === tabs.active) switchTab(k > 0 ? k - 1 : 1);
    tabs.list.splice(k, 1);
    if (tabs.active > k) tabs.active--;
    saveJSON(TABS_KEY, tabs);
    renderTabs();
    toast(`Closed ${name}.`, { action: 'Undo', ms: 10000, run: () => {
      tabs.list.splice(k, 0, gone);
      if (tabs.active >= k) tabs.active++;
      switchTab(k);
    } });
  }

  function setViewTz(v) {
    viewTz = v === 'local' ? 'local' : 'utc';
    try { localStorage.setItem(VIEW_TZ_KEY, viewTz); } catch (e) { /* storage unavailable */ }
    paintViewTz();
    renderSummary();
    update();
  }
  function paintViewTz() {
    document.querySelectorAll('[data-viewtz]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.viewtz === viewTz)));
  }

  function onClick(e) {
    const tzBtn = e.target.closest('button[data-viewtz]');
    if (tzBtn) { setViewTz(tzBtn.dataset.viewtz); return; }
    const modeBtn = e.target.closest('[data-ci2mode]');
    if (modeBtn) {
      state.ci2Mode = modeBtn.dataset.ci2mode === 'typed' ? 'typed' : 'locked';
      save();
      renderChain();
      return;
    }
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const act = btn.dataset.act, i = +btn.dataset.day;
    if (['add-leg', 'del-leg', 'add-day', 'del-day', 'tl-add-day', 'tl-del-leg', 'ci-reset', 'ci2-reset', 'co-reset'].includes(act)) pushHistory();
    if (act === 'add-leg') {
      const legs = state.days[i].legs;
      const prev = legs[legs.length - 1];
      legs.push(leg('PAX', prev ? prev.to : '', ''));
    } else if (act === 'del-leg') {
      state.days[i].legs.splice(+btn.dataset.leg, 1);
    } else if (act === 'add-day' && lastResults[state.days.length - 1] && lastResults[state.days.length - 1].eciApplied != null && !String(state.days[state.days.length - 1].nextCi || '').trim()) {
      addDutyAfterLast();
    } else if (act === 'add-day') {
      const last = state.days[state.days.length - 1];
      const lastLeg = last ? last.legs[last.legs.length - 1] : null;
      const nextCi = last ? last.nextCi : '';
      state.days.push({
        ...dutyDefaults(),
        date: last && last.date ? addDays(last.date, 1) : todayIso(),
        ci: nextCi,
        woclTz: last ? last.woclTz : R.REF.Default_TZ,
        legs: [leg(last ? last.nextType : 'PAX', lastLeg ? lastLeg.to : '', '')]
      });
      if (last) last.nextCi = '';
      tlFitPending = true;
    } else if (act === 'move-day') {
      const rc = btn.getBoundingClientRect();
      openMenu(rc.left, rc.bottom + 6, moveMenuItems(i));
      return;
    } else if (act === 'del-day') {
      reportOnDelete(i);
      state.days.splice(i, 1);
      tlFitPending = true;
      if (activeDay != null && activeDay >= state.days.length) activeDay = null;
    } else if (act === 'new-chain') {
      const rc = btn.getBoundingClientRect();
      openMenu(rc.left, rc.bottom + 6, [
        { head: `New chain <span>now: ${esc(tabLabel(state))}</span>` },
        { label: 'New chain in a new tab', hint: 'this one is kept', run: () => newTab(blankChain()) },
        { label: 'Copy this chain to a new tab', hint: 'try changes', run: () => newTab(JSON.parse(JSON.stringify(state))) },
        { sep: true },
        { label: 'Clear this chain', danger: true, hint: 'one empty day', run: () => {
            pushHistory();
            state = blankChain();
            reportDay = null; reportLeg = null; activeDay = null; tlFitPending = true;
            save(); renderChain();
            toast('Chain cleared: one empty day for today.', { tone: 'ok', action: 'Undo', run: undo });
          } }
      ]);
      return;
    } else if (act === 'tab-go') {
      switchTab(+btn.dataset.tab);
      return;
    } else if (act === 'tab-close') {
      closeTab(+btn.dataset.tab);
      return;
    } else if (act === 'tab-new') {
      newTab(blankChain());
      return;
    } else if (act === 'est-reset') {
      state.est = estDefaults();
      renderSettings();
    } else if (act === 'tl-del-leg') {
      const legs = state.days[i].legs;
      if (legs.length > 1) legs.splice(+btn.dataset.leg, 1);
    } else if (act === 'tl-fit') {
      tlFitPending = true;
      tlFitAll = true;
      update();
      const sc = byId('ctl-scroll'); if (sc) sc.scrollLeft = 0;
      return;
    } else if (act === 't-legs') {
      const d = state.days[i];
      d.tlClosed = !d.tlClosed;
      const row = document.querySelector(`#summary-table tr[data-legs="${i}"]`);
      if (row) row.hidden = d.tlClosed;
      btn.setAttribute('aria-expanded', String(!d.tlClosed));
      btn.title = `${d.tlClosed ? 'Show' : 'Hide'} the legs`;
      save();
      return;
    } else if (act === 'read-day') {
      readForDay(i);
      return;
    } else if (act === 'read-open') {
      openReader(null);
      return;
    } else if (act === 'viol-go') {
      const j = btn.dataset.leg != null ? +btn.dataset.leg : null;
      openReport(i, j, false);
      const host = byId('ctl-report');
      if (host && !host.hidden) host.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    } else if (act === 'rp-prev' || act === 'rp-next') {
      if (reportDay == null) return;
      openReport(Math.max(0, Math.min(state.days.length - 1, reportDay + (act === 'rp-next' ? 1 : -1))), null, 'lane');
      return;
    } else if (act === 'rp-close') {
      closeReport();
      return;
    } else if (act === 'rp-list') {
      const d = reportDay;
      if (d != null) openDayCard(d, null);
      return;
    } else if (act === 'rp-show') {
      const host = byId('ctl-report');
      if (host && !host.hidden) host.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    } else if (act === 'ci2-reset') {
      state.days[i].ci2 = '';
    } else if (act === 'toggle-day') {
      setCollapsed(i, !state.days[i].collapsed);
      return;
    } else if (act === 'collapse-all' || act === 'expand-all') {
      state.days.forEach((d, k) => setCollapsed(k, act === 'collapse-all'));
      return;
    } else if (act === 'co-reset') {
      state.days[i].checkout = '';
      state.days[i].checkoutMandatory = false;
      save();
      update();
      return;
    } else if (act === 'ci-reset') {
      state.days[i].ci = '';
      state.days[i].ciExtra = '';
      save();
      update();
      return;
    } else if (act === 'tl-add-leg') {
      // "+" at the end of a lane: a blank leg, or legs read from a screenshot or text
      const rc = btn.getBoundingClientRect();
      openMenu(rc.left, rc.bottom + 6, [
        { head: `Day ${i + 1} · add after the last leg` },
        { label: 'Blank leg', hint: '1:00', run: () => insertBlankLeg(i, state.days[i].legs.length - 1, 'after') },
        { label: 'From a screenshot…', hint: 'or Ctrl+V now', run: () => readInto(`add:${i}`) },
        { label: 'From text…', run: () => openReader(`add:${i}`) }
      ], rc.top);
      menuAdd = `add:${i}`;
      return;
    } else if (act === 'tl-add-leg-pre') {
      // "+" at the start of a lane: a leg before leg 1
      const rc = btn.getBoundingClientRect();
      openMenu(rc.left, rc.bottom + 6, [
        { head: `Day ${i + 1} · add before leg 1` },
        { label: 'Blank leg', hint: '1:00', run: () => insertBlankLeg(i, 0, 'before') },
        { label: 'From a screenshot…', hint: 'or Ctrl+V now', run: () => readInto(`pre:${i}`) },
        { label: 'From text…', run: () => openReader(`pre:${i}`) }
      ], rc.top);
      menuAdd = `pre:${i}`;
      return;
    } else if (act === 'tl-add-day') {
      addDutyAfterLast();
    } else if (act === 'tl-zoom-in' || act === 'tl-zoom-out') {
      const k = TL_SCALES.indexOf(tlScale) + (act === 'tl-zoom-in' ? 1 : -1);
      tlScale = TL_SCALES[Math.max(0, Math.min(TL_SCALES.length - 1, k))];
      update();
      return;
    } else if (act === 'cols-all' || act === 'cols-none') {
      shown = new Set(act === 'cols-all' ? HIDDEN.map(c => c.k) : []);
      saveJSON(COLS_KEY, [...shown]);
      renderChain();
      return;
    } else {
      return;
    }
    save();
    renderChain();
  }

  document.addEventListener('input', e => { if (e.target.type !== 'checkbox' && e.target.tagName !== 'SELECT') onField(e); });
  document.addEventListener('change', e => { if (e.target.type === 'checkbox' || e.target.tagName === 'SELECT' || e.target.type === 'date') onField(e); });
  document.addEventListener('focusout', onBlur);
  document.addEventListener('click', onClick);

  /* ---------- folded drag settings and tips ---------- */
  const uiPrefs = Object.assign({ tools: false, tips: false }, loadJSON('dutychain.ui') || {});
  function paintFolds() {
    [['btn-drag-settings', 'ctl-tools', 'tools'], ['btn-help', 'ctl-tips', 'tips']].forEach(([b, box, k]) => {
      const btn = byId(b), el = byId(box);
      if (btn) btn.setAttribute('aria-expanded', String(!!uiPrefs[k]));
      if (el) el.hidden = !uiPrefs[k];
    });
    const sum = byId('drag-sum');
    if (sum) {
      const on = [dragOpts.magnet && 'magnet', dragOpts.legal && 'stay legal', dragOpts.ripple && 'ripple'].filter(Boolean);
      sum.textContent = `${dragOpts.step} min${on.length ? ' · ' + on.join(' · ') : ''}`;
    }
  }
  function toggleFold(k) { uiPrefs[k] = !uiPrefs[k]; saveJSON('dutychain.ui', uiPrefs); paintFolds(); }
  (function initFolds() {
    const gear = byId('btn-drag-settings');
    if (gear) {
      gear.insertAdjacentHTML('beforeend', ' <small class="drag-sum" id="drag-sum"></small>');
      gear.addEventListener('click', () => toggleFold('tools'));
    }
    const help = byId('btn-help');
    if (help) help.addEventListener('click', () => toggleFold('tips'));
    document.addEventListener('keydown', e => {
      if (e.key === '?' && !e.ctrlKey && !e.metaKey && !e.target.closest('input, select, textarea, [contenteditable]')) { e.preventDefault(); toggleFold('tips'); }
    });
    document.addEventListener('change', e => { if (e.target.closest('[data-dragopt]')) setTimeout(paintFolds, 0); });
    document.addEventListener('click', e => { if (e.target.closest('[data-step]')) setTimeout(paintFolds, 0); });
    paintFolds();
  })();

  /* ---------- ICAO suggestions in the From / To boxes ---------- */
  (function initIcaoSuggest() {
    let box = null, input = null, items = [], sel = 0;
    const close = () => { if (box) box.remove(); box = null; input = null; items = []; };
    const place = () => {
      if (!box || !input) return;
      const rc = input.getBoundingClientRect();
      if (rc.bottom < 0 || rc.top > window.innerHeight) { close(); return; }
      box.style.left = Math.max(8, Math.min(rc.left, window.innerWidth - box.offsetWidth - 8)) + 'px';
      const below = rc.bottom + 4, h = box.offsetHeight;
      box.style.top = (below + h > window.innerHeight - 8 && rc.top - h - 4 > 8 ? rc.top - h - 4 : below) + 'px';
    };
    const paint = () => {
      if (!box) return;
      box.innerHTML = items.map((a, k) => `<li role="option" id="icao-opt-${k}" data-k="${k}" aria-selected="${k === sel}" class="${k === sel ? 'is-sel' : ''}">
        <b>${esc(a.icao)}</b><span>${esc(a.city || a.name)}</span><small>${esc(a.name)}${a.country ? ' · ' + esc(a.country) : ''}</small></li>`).join('');
      if (input) input.setAttribute('aria-activedescendant', items.length ? `icao-opt-${sel}` : '');
      place();
    };
    const show = el => {
      const q = el.value.trim().toUpperCase();
      const found = q.length >= 1 && q.length <= 4 ? R.searchIcao(q, 8) : [];
      // nothing to suggest, or the code is already complete and exact
      if (!found.length || (found.length === 1 && found[0].icao === q)) { close(); return; }
      if (!box || input !== el) {
        close();
        box = document.createElement('ul');
        box.className = 'icao-list';
        box.id = 'icao-list';
        box.setAttribute('role', 'listbox');
        document.body.appendChild(box);
        box.addEventListener('mousedown', e => e.preventDefault());   // keep the focus in the box
        box.addEventListener('click', e => { const li = e.target.closest('li[data-k]'); if (li) pick(+li.dataset.k); });
        input = el;
        el.setAttribute('aria-controls', 'icao-list');
        el.setAttribute('aria-autocomplete', 'list');
      }
      items = found; sel = 0;
      paint();
    };
    const pick = k => {
      const a = items[k], el = input;
      if (!a || !el) return;
      close();
      el.value = a.icao;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      // move on: From → To, To → off-block
      const next = el.id && el.dataset.field === 'from' ? byId(el.id.replace(/-from$/, '-to')) : el.id && el.dataset.field === 'to' ? byId(el.id.replace(/-to$/, '-off')) : null;
      if (next) { next.focus(); if (next.select) next.select(); }
    };
    const isCode = el => el && el.matches && el.matches('input.field.code');
    document.addEventListener('input', e => { if (isCode(e.target)) show(e.target); });
    document.addEventListener('focusin', e => { if (isCode(e.target) && e.target.value.trim().length >= 2) show(e.target); });
    document.addEventListener('focusout', e => { if (e.target === input) setTimeout(() => { if (document.activeElement !== input) close(); }, 0); });
    document.addEventListener('keydown', e => {
      if (!box || e.target !== input) return;
      if (e.key === 'ArrowDown') { e.preventDefault(); sel = (sel + 1) % items.length; paint(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); sel = (sel - 1 + items.length) % items.length; paint(); }
      else if (e.key === 'Enter' || (e.key === 'Tab' && !e.shiftKey && input.value.trim().length >= 2)) { e.preventDefault(); pick(sel); }
      else if (e.key === 'Escape') { e.preventDefault(); close(); }
    }, true);
    window.addEventListener('scroll', place, { passive: true, capture: true });
    window.addEventListener('resize', place);
  })();

  /* ---------- read a schedule from a screenshot (Cloudflare AI) or pasted text ---------- */
  const reader = { el: null, rows: [], busy: false };
  const STOP = new Set(['PAX', 'POS', 'UTC', 'LT', 'LOC', 'STD', 'STA', 'ETD', 'ETA', 'ATD', 'ATA', 'OFF', 'ON', 'BLK', 'DAY', 'THE', 'AND', 'FOR', 'DEP', 'ARR',
    'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN', 'JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC', 'CREW', 'FERRY', 'TYPE', 'FROM', 'TO']);
  const MONTHS = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 };
  const iso = (y, m, d) => `${String(y).length === 2 ? '20' + y : y}-${pad(m)}-${pad(d)}`;
  function normTime(v) {
    const m = String(v == null ? '' : v).trim().match(/^(\d{1,2})[:.h]?(\d{2})/);
    if (!m || +m[1] > 23 || +m[2] > 59) return '';
    return pad(+m[1]) + ':' + m[2];
  }
  function normType(v) {
    const t = String(v || '').toUpperCase();
    if (/FERRY|FRY/.test(t)) return 'Ferry';
    if (/POSITION|\bPOS\b|DEADHEAD|\bDH\b/.test(t)) return 'Positioning';
    if (/LINEAGE|LIN\b/.test(t)) return 'Lineage';
    if (/PAX|PASSENGER|CHARTER|REV/.test(t)) return 'PAX';
    return '';
  }
  function normCode(v) {
    const c = String(v || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    const a = R.airport(c);
    return { code: a ? a.icao : c, ok: !!a };
  }
  function normDate(v) {
    const t = String(v || '').trim().toUpperCase();
    let m;
    if ((m = t.match(/(\d{4})-(\d{1,2})-(\d{1,2})/))) return iso(m[1], +m[2], +m[3]);
    if ((m = t.match(/(\d{1,2})[./](\d{1,2})[./](\d{2,4})/))) return iso(m[3], +m[2], +m[1]);
    if ((m = t.match(/(\d{1,2})\s?(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[A-Z]*\s?(\d{2,4})?/))) {
      return iso(m[3] || new Date().getUTCFullYear(), MONTHS[m[2]], +m[1]);
    }
    return '';
  }
  // Plain text: one leg per line with two airport codes and (usually) two times
  function parseScheduleText(txt) {
    const rows = [];
    let lastDate = '';
    String(txt || '').split(/\r?\n/).forEach(line => {
      let up = ' ' + line.toUpperCase() + ' ';
      const date = normDate(up);
      if (date) lastDate = date;
      up = up.replace(/\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[./]\d{1,2}[./]\d{2,4}|\d{1,2}\s?(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[A-Z]*\s?\d{0,4}/g, ' ');
      const words = up.match(/\b[A-Z]{3,4}\b/g) || [];
      let codes = words.filter(w => w.length === 4 && !STOP.has(w) && R.airport(w));
      if (codes.length < 2) codes = words.filter(w => !STOP.has(w) && R.airport(w));
      const times = (up.match(/\b([01]?\d|2[0-3])[:.h]?[0-5]\d\b/g) || []).map(normTime).filter(Boolean);
      if (codes.length < 2) return;
      const threeLetter = codes[0].length === 3 && codes[1].length === 3;
      rows.push({ use: true, type: threeLetter ? 'Positioning' : (normType(up) || 'PAX'), from: R.airport(codes[0]).icao, to: R.airport(codes[1]).icao, rawFrom: codes[0], rawTo: codes[1], off: times[0] || '', on: times[1] || '', date: date || lastDate, iataSource: threeLetter, localTimes: threeLetter });
    });
    return rows;
  }
  function rowsFromAi(legs) {
    const raw = v => String(v || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    return (Array.isArray(legs) ? legs : []).map(l => {
      const rf = raw(l.from), rt = raw(l.to), threeLetter = rf.length === 3 && rt.length === 3;
      const af = R.airport(rf), at = R.airport(rt);
      // leg type from the code format only: 3-letter IATA = Positioning, anything else = PAX (the default)
      return { use: true, type: threeLetter ? 'Positioning' : 'PAX',
        from: af ? af.icao : rf, to: at ? at.icao : rt, rawFrom: rf, rawTo: rt,
        off: normTime(l.off), on: normTime(l.on), date: normDate(l.date), iataSource: threeLetter, localTimes: threeLetter };
    }).filter(r => r.from || r.to);
  }

  /* ---------- airport codes the AI misread ----------
     Blurred screenshots give codes like LFMH for LFMN or LYBV for LYBE. Every code read is checked:
       1. a code you corrected before is replaced by what you typed then (learned, kept in this browser);
       2. a code that is not a real airport is replaced by the closest real one, trying the usual misreads
          (0/O/D/Q, 1/I/L/T, 8/B, 5/S, 2/Z, 6/G, C/G, M/N/H, E/F, Y/V/U, K/X, P/R/F, W/V) and, as a last resort, any
          one letter, preferring the airport that joins the route (arrival of the leg before / departure of the next)
          and airports already in the chain;
       3. where two legs do not join and the two codes differ only by misreads, both get the more likely code.
     Corrected codes are not marked; the toast says how many were corrected. */
  const CODE_FIX_KEY = 'dutychain.codeFixes';
  const loadFixes = () => loadJSON(CODE_FIX_KEY) || {};
  const CONFUSE = ['0ODQ', '1ILT', '8B', '5S', '2Z', '6G', 'CG', 'MNH', 'EF', 'YVU', 'KX', 'PRF', 'WV', 'AH'];
  const confusable = (a, b) => a === b || CONFUSE.some(g => g.includes(a) && g.includes(b));
  const nearChars = c => [...new Set(CONFUSE.filter(g => g.includes(c)).join('').replace(c, '').split('').filter(x => x !== c))];
  const isIcao = c => /^[A-Z0-9]{4}$/.test(c) && !!R.airport(c) && R.airport(c).icao === c;
  const sameButMisread = (a, b) => a && b && a.length === b.length && a !== b && [...a].every((ch, k) => confusable(ch, b[k]));
  function codeCandidates(raw) {
    const out = new Map();   // code -> cost
    const add = (c, cost) => { if (isIcao(c) && (!out.has(c) || out.get(c) > cost)) out.set(c, cost); };
    if (/^[A-Z0-9]{3}$/.test(raw)) {
      // one letter of the ICAO code was not read: put each letter in each place
      const ALL3 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
      for (let a = 0; a <= 3; a++) ALL3.forEach(x => add(raw.slice(0, a) + x + raw.slice(a), 3));
      return out;
    }
    if (/^[A-Z0-9]{5}$/.test(raw)) {
      // one character too many: drop each in turn
      [...raw].forEach((ch, a) => add(raw.slice(0, a) + raw.slice(a + 1), 2));
      return out;
    }
    if (!/^[A-Z0-9]{4}$/.test(raw)) return out;
    const chars = [...raw];
    // one or two usual misreads
    chars.forEach((ch, a) => nearChars(ch).forEach(x => {
      const one = chars.slice(); one[a] = x; add(one.join(''), 1);
      one.forEach((ch2, b) => { if (b > a) nearChars(ch2).forEach(y => { const two = one.slice(); two[b] = y; add(two.join(''), 2); }); });
    }));
    // any one letter (badly blurred)
    const ALL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
    chars.forEach((ch, a) => ALL.forEach(x => { if (x !== ch) { const one = chars.slice(); one[a] = x; add(one.join(''), 3); } }));
    // still nothing: any two letters (keeps the region letter if it is a letter)
    if (!out.size) chars.forEach((ch, a) => chars.forEach((ch2, b) => {
      if (b <= a) return;
      ALL.forEach(x => ALL.forEach(y => { const two = chars.slice(); two[a] = x; two[b] = y; add(two.join(''), a === 0 ? 6 : 5); }));
    }));
    return out;
  }
  function fixCodes(rows) {
    const learned = loadFixes();
    const learnedTargets = new Set(Object.values(learned));
    const inChain = new Set();
    state.days.forEach(d => d.legs.forEach(l => { if (l.from) inChain.add(l.from.toUpperCase()); if (l.to) inChain.add(l.to.toUpperCase()); }));
    const mark = (r, f, was, why, alts) => { r.fix = r.fix || {}; r.fix[f] = { was, now: r[f], why, alts: alts || [] }; };
    // pass 1: learned codes and real airports
    rows.forEach(r => ['from', 'to'].forEach(f => {
      const raw = r[f === 'from' ? 'rawFrom' : 'rawTo'] || r[f];
      if (raw && learned[raw]) { r[f] = learned[raw]; if (r[f] !== raw) mark(r, f, raw, 'learned'); r[f + 'Ok'] = true; return; }
      r[f + 'Ok'] = isIcao(r[f]);   // schedules always use 4-letter ICAO codes
    }));
    // pass 2: codes that are not airports, using the route around them
    rows.forEach((r, k) => ['from', 'to'].forEach(f => {
      if (r[f + 'Ok'] || !r[f]) return;
      const raw = r[f];
      const joins = f === 'from' ? (rows[k - 1] && rows[k - 1].toOk ? rows[k - 1].to : null) : (rows[k + 1] && rows[k + 1].fromOk ? rows[k + 1].from : null);
      const other = r[f === 'from' ? 'to' : 'from'];   // a leg never departs and arrives at the same airport
      const cands = [...codeCandidates(raw)].filter(([c]) => c !== other).map(([c, cost]) => ({ c, cost: cost - (c === joins ? 4 : 0) - (inChain.has(c) ? 2 : 0) - (learnedTargets.has(c) ? 2 : 0) }));
      if (!cands.length) return;
      cands.sort((a, b) => a.cost - b.cost);
      r[f] = cands[0].c; r[f + 'Ok'] = true;
      mark(r, f, raw, 'misread', cands.slice(1, 4).map(x => x.c));
    }));
    // pass 3: a leg that departs and arrives at the same airport has one code wrong: the end that does not join the
    // route is re-read (the arrival when the departure joins the leg before, otherwise the departure)
    rows.forEach((r, k) => {
      if (!r.from || r.from !== r.to) return;
      const p = rows[k - 1], n = rows[k + 1];
      const f = p && p.to === r.from ? 'to' : n && n.from === r.to ? 'from' : 'to';
      const raw = r[f === 'from' ? 'rawFrom' : 'rawTo'] || r[f];
      const joins = f === 'from' ? (p ? p.to : null) : (n ? n.from : null);
      const keep = r[f === 'from' ? 'to' : 'from'];
      const cands = [...codeCandidates(raw)].filter(([c]) => c !== keep)
        .map(([c, cost]) => ({ c, cost: cost - (c === joins ? 4 : 0) - (inChain.has(c) ? 2 : 0) - (learnedTargets.has(c) ? 2 : 0) }))
        .sort((a, b) => a.cost - b.cost);
      if (joins && joins !== keep && !cands.some(x => x.c === joins)) cands.unshift({ c: joins, cost: 0 });
      if (cands.length) { const was = r[f]; r[f] = cands[0].c; mark(r, f, was, 'same airport'); }
    });
    // pass 4: legs that do not join, where the two codes differ only by misreads
    const weight = c => (inChain.has(c) ? 2 : 0) + (learnedTargets.has(c) ? 2 : 0) + rows.reduce((n, r) => n + (r.from === c) + (r.to === c), 0);
    rows.forEach((r, k) => {
      const p = rows[k - 1];
      if (!p) return;
      if (!r.from && p.to) { r.from = p.to; mark(r, 'from', '', 'filled'); return; }
      if (sameButMisread(p.to, r.from)) {
        const keep = weight(p.to) >= weight(r.from) ? p.to : r.from;
        if (p.to !== keep) { const was = p.to; p.to = keep; mark(p, 'to', was, 'joined'); }
        if (r.from !== keep) { const was = r.from; r.from = keep; mark(r, 'from', was, 'joined'); }
      }
    });
    return rows;
  }
  // a read leg remembers what the AI read, so a correction you make can be learned
  function legFromRow(r, typeFallback) {
    const l = leg(R.DEP_TYPES.includes(r.type) ? r.type : typeFallback || 'PAX', r.from, r.to, r.off || '', r.on || '');
    if (r.rawFrom) l.aiFrom = r.rawFrom;
    if (r.rawTo) l.aiTo = r.rawTo;
    return l;
  }
  // when you change a code the AI read, that correction is learned for next time
  function learnCodeFix(l, f, val) {
    const raw = l[f === 'from' ? 'aiFrom' : 'aiTo'];
    const a = R.airport(String(val || '').trim());
    if (!raw || !a || raw === a.icao || String(val).trim().length < 4) return;
    // only learn real misreads: the code read was not an airport, or the two differ only by look-alike characters
    // (so changing a correctly read EDDF to EDDH because the plan changed teaches nothing)
    if (isIcao(raw) && !sameButMisread(raw, a.icao)) return;
    const learned = loadFixes();
    if (learned[raw] === a.icao) return;
    learned[raw] = a.icao;
    saveJSON(CODE_FIX_KEY, learned);
    toast(`Learned: a screenshot code read as ${raw} will be ${a.icao} from now on.`, { tone: 'ok', action: 'Forget', run: () => { const m = loadFixes(); delete m[raw]; saveJSON(CODE_FIX_KEY, m); } });
  }

  /* The AI sometimes pairs the labels of neighbouring bars wrongly (a departure taken from the next bar),
     which makes legs overlap. Legs can never overlap, so when the read legs do, they are rebuilt:
     every airport + time label is put in time order and paired again (departure, arrival, departure, …).
     The version with fewer problems is kept. Works per date; a duty over midnight is handled by starting
     the day at the longest gap. */
  function legProblems(legs) {
    let n = 0;
    legs.forEach((l, k) => {
      const off = R.parseHM(l.off), on = R.parseHM(l.on);
      if (Number.isFinite(off) && Number.isFinite(on) && R.mod(on - off) > 16 * 60) n++;        // arrives "before" it departs
      const p = legs[k - 1];
      if (p) {
        const pOn = R.parseHM(p.on);
        if (Number.isFinite(pOn) && Number.isFinite(off) && R.mod(off - pOn) > 16 * 60) n++;    // departs before the last one lands
        if (p.to && l.from && p.to !== l.from) n++;                                             // route gap
      }
    });
    return n;
  }
  function rebuildLegs(legs) {
    const ev = [];
    legs.forEach(l => {
      if (l.from && Number.isFinite(R.parseHM(l.off))) ev.push({ apt: l.from, t: R.parseHM(l.off) });
      if (l.to && Number.isFinite(R.parseHM(l.on))) ev.push({ apt: l.to, t: R.parseHM(l.on) });
    });
    if (ev.length !== legs.length * 2) return null;   // only when every leg has both ends
    ev.sort((a, b) => a.t - b.t);
    // a duty can run over midnight: start after the longest gap of the 24-hour circle
    let start = 0, gap = -1;
    ev.forEach((e, k) => { const g = R.mod(e.t - ev[(k - 1 + ev.length) % ev.length].t) || (ev.length === 1 ? 1440 : 0); if (g > gap) { gap = g; start = k; } });
    const ord = ev.slice(start).concat(ev.slice(0, start));
    const out = [];
    for (let k = 0; k < ord.length; k += 2) {
      const dep = ord[k], arr = ord[k + 1];
      const src = legs.find(l => l.from === dep.apt && R.parseHM(l.off) === dep.t) || legs.find(l => l.to === arr.apt && R.parseHM(l.on) === arr.t) || legs[0];
      out.push(Object.assign({}, src, { from: dep.apt, to: arr.apt, off: hm(dep.t), on: hm(arr.t) }));
    }
    return out;
  }
  function fixLegOrder(rows) {
    const groups = [];
    rows.forEach(r => { const g = groups.find(x => x.date === (r.date || '')); if (g) g.rows.push(r); else groups.push({ date: r.date || '', rows: [r] }); });
    let changed = false;
    const out = [];
    groups.forEach(g => {
      const before = legProblems(g.rows);
      const rebuilt = before ? rebuildLegs(g.rows) : null;
      if (rebuilt && legProblems(rebuilt) < before) { out.push(...rebuilt); changed = true; } else out.push(...g.rows);
    });
    out.reordered = changed;
    return out;
  }

  // a light sharpening pass after enlarging (unsharp mask with a 3x3 kernel)
  function sharpen(g, w, h) {
    const src = g.getImageData(0, 0, w, h), s = src.data, out = g.createImageData(w, h), d = out.data;
    const amt = 0.6;   // 0 = none, 1 = strong
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const p = (y * w + x) * 4;
        if (x === 0 || y === 0 || x === w - 1 || y === h - 1) { d[p] = s[p]; d[p + 1] = s[p + 1]; d[p + 2] = s[p + 2]; d[p + 3] = 255; continue; }
        for (let ch = 0; ch < 3; ch++) {
          const c0 = s[p + ch];
          const blur = (s[p - 4 + ch] + s[p + 4 + ch] + s[p - w * 4 + ch] + s[p + w * 4 + ch]) / 4;
          d[p + ch] = Math.max(0, Math.min(255, c0 + amt * (c0 - blur) * 2));
        }
        d[p + 3] = 255;
      }
    }
    g.putImageData(out, 0, 0);
  }
  // shrink a picture before sending it (faster, and well inside the size limit)
  function imageToDataUrl(file) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onload = () => {
        // small screenshots are enlarged (up to 3x) so the letters are bigger; big ones are kept under 2000 px
        const long = Math.max(img.naturalWidth, img.naturalHeight);
        const k = long < 1400 ? Math.min(3, 1800 / long) : Math.min(1, 2000 / long);
        const c = document.createElement('canvas');
        c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
        const g = c.getContext('2d');
        g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
        g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
        g.filter = 'contrast(125%)';    // crisper text against coloured bars
        g.drawImage(img, 0, 0, c.width, c.height);
        g.filter = 'none';
        if (k > 1.05) sharpen(g, c.width, c.height);
        URL.revokeObjectURL(url);
        // PNG keeps letter edges clean; JPEG only if the PNG would be too large to send
        let out = c.toDataURL('image/png');
        if (out.length > 5.5e6) out = c.toDataURL('image/jpeg', 0.92);
        resolve(out);
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('That file is not an image the browser can open.')); };
      img.src = url;
    });
  }

  // Screenshot rule: 3-letter IATA times are local and converted to UTC; 4-letter ICAO times are already UTC
  async function aiRead(file) {
    const dataUrl = await imageToDataUrl(file);
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 90000);
    let res, data;
    try {
      res = await fetch('/api/read-schedule', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ image: dataUrl }), signal: ctl.signal });
      data = await res.json();
    } catch (e) {
      throw new Error(e.name === 'AbortError' ? 'The AI took too long. Try a smaller or clearer screenshot.'
        : 'Reading screenshots needs the AI on your Cloudflare website, which this page cannot reach. You can paste the schedule as text instead.');
    } finally { clearTimeout(timer); }
    if (!res.ok || !data || !data.ok) throw new Error((data && data.error) || `The reader answered ${res.status}.`);
    const rows = fixLegOrder(fixCodes(rowsFromAi(data.legs)));
    // Per-leg code format is authoritative:
    // 3-letter IATA = proceedings/Positioning + LOCAL times converted to UTC;
    // 4-letter ICAO = UTC times, never local-time converted.
    rows.forEach(r => {
      r.localTimes = !!r.iataSource;
      if (r.iataSource) r.type = 'Positioning';
    });
    rows.localTimes = rows.some(r => r.localTimes);
    return rows;
  }

  /* Read flights → duties. Flights are grouped by date, and a group is split again wherever the ground time is
     long enough for the shortest legal rest (10:00 away + 0:15 check-out + 0:30 report = 10:45): one date can
     hold two duties with a full rest between them. `shift` = days after the group's date the duty starts. */
  const REST_SPLIT = R.REF.Rest_Away + R.REF.CheckOut + R.REF.Dep_Ferry;
  let lastRestSplits = [];
  function splitByRest(rows) {
    const byDate = [];
    rows.forEach(r => { const g = byDate.find(x => x.date === (r.date || '')); if (g) g.rows.push(r); else byDate.push({ date: r.date || '', rows: [r] }); });
    const out = [];
    lastRestSplits = [];
    byDate.forEach(g => {
      let prev = null, cur = null;
      g.rows.forEach(r => {
        const roll = t => { const tod = R.parseHM(t); if (!Number.isFinite(tod)) return null; let a = tod; while (prev != null && a < prev) a += R.DAY; return a; };
        const off = roll(r.off);
        if (cur && off != null && cur.lastOn != null && off - cur.lastOn >= REST_SPLIT) {
          lastRestSplits.push(off - cur.lastOn);
          cur = null;
        }
        if (!cur) { cur = { date: g.date, rows: [], shift: off != null ? Math.floor(off / R.DAY) : (prev != null ? Math.floor(prev / R.DAY) : 0), lastOn: null }; out.push(cur); }
        cur.rows.push(r);
        if (off != null) prev = off;
        const on = roll(r.on);
        if (on != null) { prev = on; cur.lastOn = on; }
      });
    });
    return out;
  }

  // Put read flights into day `target` (its legs are replaced) or 'new' (new days at the end).
  // A schedule with several dates fills the target day with the first date and adds days after it.
  let justRead = new Set();
  function applyRows(rows, target) {
    rows = rows.filter(r => r.from && r.to);
    if (!rows.length) return null;
    pushHistory();
    const isoOf = a => new Date(Math.floor(a / R.DAY) * R.DAY * 60000).toISOString().slice(0, 10);
    const groups = splitByRest(rows);
    // Read times → stored UTC times, the same way for every target.
    // ICAO legs are UTC already. IATA legs are local: off-block at the departure airport, on-block at the
    // arrival airport, each with that airport's summer or winter offset on the date the leg has in the chain.
    // A time earlier than the one before it is read as the next day.
    const place = (list, date, after, typeFallback) => {
      const base = R.dateToAbs(date);
      let prev = after != null ? after : null, firstOff = null;
      const fix = (t, aptCode, asLocal) => {
        const tod = R.parseHM(t); if (!Number.isFinite(tod)) return null;
        let a = base + tod;
        if (asLocal) a = localToUtc(a, aptCode);
        while (prev != null && a < prev) a += R.DAY;
        prev = a; return a;
      };
      const legs = list.map((r, k) => {
        const off = fix(r.off, r.from, r.localTimes), on = fix(r.on, r.to, r.localTimes);
        if (k === 0 && off != null) firstOff = off;
        return Object.assign(legFromRow(r, typeFallback), { off: off != null ? hm(off) : '', on: on != null ? hm(on) : '' });
      });
      return { legs, firstOff, date: firstOff != null ? isoOf(firstOff) : date };
    };
    const build = (g, fallbackDate) => place(g.rows, addDays(g.date || fallbackDate || todayIso(), g.shift || 0), null);
    const lastOnOf = (i, j) => { const r = lastResults[i], t = r && r.legTimes && r.legTimes[j]; return t && t.on != null ? t.on : null; };
    const touched = [];
    const legT = /^leg:(\d+):(\d+)$/.exec(String(target));
    const addT = /^add:(\d+)$/.exec(String(target));
    const preT = /^pre:(\d+)$/.exec(String(target));
    if (preT) {
      // "+" at the start of a lane: the flights read go before leg 1, which keeps its times
      const i = +preT[1], day = state.days[i];
      if (!day) return null;
      pinFirstLeg(i);
      const out = place(rows, rows[0].date || day.date || todayIso(), null);
      day.legs.splice(0, 0, ...out.legs);
      day.date = out.date;
      afterInsert(i, 0, out.legs.length);
      touched.push(i);
    } else if (addT) {
      // "+" at the end of a lane: the flights read are added after the last leg
      const i = +addT[1], day = state.days[i];
      if (!day) return null;
      const out = place(rows, rows[0].date || day.date || todayIso(), lastOnOf(i, day.legs.length - 1));
      day.legs.push(...out.legs);
      day.sectors = '';
      touched.push(i);
    } else if (legT) {
      // one leg: the read flight(s) replace that leg; more than one are inserted after it
      const i = +legT[1], j = +legT[2], day = state.days[i];
      if (!day || !day.legs[j]) return null;
      const out = place(rows, rows[0].date || day.date || todayIso(), j > 0 ? lastOnOf(i, j - 1) : null, day.legs[j].type);
      day.legs.splice(j, 1, ...out.legs);
      if (j === 0) {
        day.date = out.date;
        day.ci = ''; day.ciExtra = '';
      }
      day.sectors = '';
      if (day.dutyType === 'split' && day.legs.length < 2) day.dutyType = 'std';
      touched.push(i);
    } else if (target === 'new') {
      const last = state.days[state.days.length - 1];
      groups.forEach((g, gi) => {
        const out = build(g, last && last.date ? addDays(last.date, 1) : todayIso());
        state.days.push({ ...dutyDefaults(), woclTz: last ? last.woclTz : R.REF.Default_TZ, date: out.date, legs: out.legs });
        touched.push(state.days.length - 1);
      });
      if (last) last.nextCi = '';
    } else {
      const i = +target, day = state.days[i];
      groups.forEach((g, gi) => {
        const out = build(g, day.date || todayIso());
        if (gi === 0) {
          Object.assign(day, { legs: out.legs, date: out.date, ci: '', ciExtra: '', ci2: '', sectors: '' });
          if (day.dutyType === 'split' && day.legs.length < 2) day.dutyType = 'std';
          touched.push(i);
        } else {
          state.days.splice(i + gi, 0, { ...dutyDefaults(), woclTz: day.woclTz, date: out.date, legs: out.legs });
          touched.push(i + gi);
        }
      });
    }
    justRead = new Set(touched);
    tlFitPending = true;
    save();
    renderChain();
    touched.forEach(k => {
      const card = byId(`day-${k}`); if (card) card.classList.add('just-read');
      document.querySelectorAll(`#summary-table tr[data-row="${k}"], #summary-table tr[data-legs="${k}"]`).forEach(tr => tr.classList.add('just-read'));
    });
    setTimeout(() => { justRead = new Set(); document.querySelectorAll('.just-read').forEach(el => el.classList.remove('just-read')); update(); }, 2600);
    return touched;
  }

  const restSplitNote = () => lastRestSplits.length
    ? ` A ground time of ${lastRestSplits.map(dur).join(', ')} is long enough for rest, so the flights after it start a new duty${lastRestSplits.length > 1 ? 's' : ''}.` : '';

  /* small notice at the bottom of the screen, with an optional button */
  let toastTimer = 0;
  function toast(msg, opts) {
    const o = opts || {};
    let t = byId('toast');
    if (!t) { t = document.createElement('div'); t.id = 'toast'; t.className = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
    t.className = 'toast' + (o.tone ? ' ' + o.tone : '');
    t.innerHTML = `<span>${esc(msg)}</span>${o.action ? `<button type="button" class="link-btn" data-toast="act">${esc(o.action)}</button>` : ''}<button type="button" class="icon-btn" data-toast="close" aria-label="Close">×</button>`;
    t.onclick = e => {
      const b = e.target.closest('[data-toast]');
      if (!b) return;
      if (b.dataset.toast === 'act' && o.run) o.run();
      t.remove();
    };
    clearTimeout(toastTimer);
    if (!o.stay) toastTimer = setTimeout(() => { const x = byId('toast'); if (x) x.remove(); }, o.ms || 7000);
  }
  const dayName = target => {
    const m = /^leg:(\d+):(\d+)$/.exec(String(target));
    if (m) return `Day ${+m[1] + 1} leg ${+m[2] + 1}`;
    const a = /^add:(\d+)$/.exec(String(target));
    if (a) return `the end of Day ${+a[1] + 1}`;
    const pr = /^pre:(\d+)$/.exec(String(target));
    if (pr) return `the start of Day ${+pr[1] + 1}`;
    return target === 'new' ? 'a new day' : `Day ${+target + 1}`;
  };

  // read a screenshot straight into a day
  let readBusy = false;
  async function readImageInto(file, target) {
    if (readBusy) return;
    readBusy = true;
    closeReader();
    toast(`Reading the screenshot for ${dayName(target)}…`, { tone: 'busy', stay: true });
    try {
      const rows = await aiRead(file);
      const touched = rows.length ? applyRows(rows, target) : null;
      if (!touched) {
        toast('No flights could be read from this picture. Try a sharper screenshot, or paste the text.', { tone: 'bad', action: 'Paste text', run: () => openReader(target) });
      } else {
        const n = rows.filter(r => r.from && r.to).length;
        const unknown = rows.some(r => !R.airport(r.from) || !R.airport(r.to));
        const where = /^(leg|add):/.test(String(target)) ? dayName(target)
          : touched.length > 1 ? `Days ${touched[0] + 1}–${touched[touched.length - 1] + 1}` : `Day ${touched[0] + 1}`;
        const lt = rows.some(r => r.localTimes) ? ' Local leg times were converted to UTC using the departure and arrival airports.' : '';
        const nFix = rows.reduce((n, r) => n + (r.fix ? Object.keys(r.fix).length : 0), 0);
        const ro = (rows.reordered ? ' Some times were paired up again so the legs follow each other without overlapping: check them.' : '') + restSplitNote() + (nFix ? ` ${nFix} airport ${nFix === 1 ? 'code was' : 'codes were'} matched to the closest real airport.` : '');
        toast(`${where}: ${n} ${n === 1 ? 'flight' : 'flights'} read.${unknown ? ' Some airport codes were not found, check the red boxes.' : lt || ro ? '' : ' Check them in the table or the timeline.'}${lt}${ro}`,
          { tone: unknown || lt || ro ? 'watch' : 'ok', action: 'Undo', run: undo, ms: lt || ro ? 16000 : 12000 });
        if (touched.length === 1 && target !== 'new') {
          const lm = /^leg:\d+:(\d+)$/.exec(String(target));
          openReport(touched[0], lm ? +lm[1] : null, false);
        }
      }
    } catch (e) {
      toast(e.message, { tone: 'bad', action: 'Paste text', run: () => openReader(target), ms: 12000 });
    } finally { readBusy = false; }
  }

  // which day a paste is for: the day you are working in, the one open in the timeline, or the highlighted one
  function pasteTarget(el) {
    const inDay = el && el.closest && (el.closest('.day') || el.closest('#summary-table tr[data-row], #summary-table tr[data-legs]'));
    if (inDay) {
      if (inDay.id && inDay.id.startsWith('day-')) return String(+inDay.id.split('-')[1]);
      return String(inDay.dataset.row != null ? inDay.dataset.row : inDay.dataset.legs);
    }
    if (reportDay != null) return String(reportDay);
    if (activeDay != null && state.days[activeDay]) return String(activeDay);
    return 'new';
  }

  // "Paste screenshot" items: wait for Ctrl+V. The clipboard is NOT read straight away, because it may
  // still hold an older screenshot (for example one pasted into "Read schedule" earlier).
  async function readForDay(i) { return readInto(String(i)); }
  // the same for one leg (`leg:i:j`, the flight read replaces it) or the end of a day (`add:i`)
  const readForLeg = (i, j) => readInto(`leg:${i}:${j}`);
  function readInto(target) { armPaste(target); }


  function readerTargets(sel) {
    const lm = /^leg:(\d+):(\d+)$/.exec(String(sel));
    const legOpt = lm && state.days[+lm[1]] && state.days[+lm[1]].legs[+lm[2]]
      ? opt(sel, sel, `Day ${+lm[1] + 1} · Leg ${+lm[2] + 1} ${legCodes(state.days[+lm[1]].legs[+lm[2]])} (replace this leg)`) : '';
    const am = /^add:(\d+)$/.exec(String(sel));
    const addOpt = am && state.days[+am[1]] ? opt(sel, sel, `Day ${+am[1] + 1} (add after its last leg)`) : '';
    const pm = /^pre:(\d+)$/.exec(String(sel));
    const preOpt = pm && state.days[+pm[1]] ? opt(sel, sel, `Day ${+pm[1] + 1} (add before leg 1)`) : '';
    return legOpt + addOpt + preOpt + state.days.map((d, i) => opt(String(i), sel, `Day ${i + 1}${d.date ? ' · ' + d.date : ''} (replace its legs)`)).join('') + opt('new', sel, 'New day(s) at the end');
  }
  function openReader(target) {
    closeReader();
    const tgt = target != null ? String(target) : pasteTarget(null);
    const back = document.createElement('div');
    back.className = 'rd-back';
    back.innerHTML = `
      <div class="rd" role="dialog" aria-modal="true" aria-labelledby="rd-title">
        <header class="rd-head"><h2 id="rd-title">Read a schedule</h2><button type="button" class="icon-btn" data-rd="close" aria-label="Close">×</button></header>
        <label class="inp rd-target"><span>Put the flights into</span><select class="field" id="rd-target">${readerTargets(tgt)}</select></label>
        <div class="rd-drop" id="rd-drop">
          <p><b>Paste a screenshot</b> (<kbd>Ctrl</kbd>+<kbd>V</kbd>), drop an image here, or
            <label class="link-btn rd-file">choose a file<input type="file" id="rd-file" accept="image/*" hidden></label>. 3-letter IATA legs are proceedings/Positioning and their local times are converted to UTC. 4-letter ICAO leg times are always UTC.</p>
          <p class="rd-or">… or paste the schedule as text, one flight per line:</p>
          <textarea id="rd-text" rows="3" spellcheck="false" placeholder="19.10.2026  LKPR LFPB 08:00 10:30 PAX&#10;LFPB EGCC 13:15 15:25 Ferry"></textarea>
          <p class="rd-status" id="rd-status" role="status"></p>
        </div>
        <footer class="rd-foot">
          <span class="muted rd-tip">Tip: click in a day (card, table or timeline) and press <kbd>Ctrl</kbd>+<kbd>V</kbd> to skip this window.${Object.keys(loadFixes()).length ? ` · Learned code fixes: ${Object.keys(loadFixes()).length} <button type="button" class="link-btn" data-rd="forget-fixes" title="${esc(Object.entries(loadFixes()).map(([a, b]) => a + ' → ' + b).join(', '))}">Forget them</button>` : ''}</span>
          <span class="rd-actions">
            <button type="button" class="btn ghost" data-rd="close">Cancel</button>
            <button type="button" class="btn" data-rd="text" id="rd-apply" disabled>Add the flights</button>
          </span>
        </footer>
      </div>`;
    document.body.appendChild(back);
    reader.el = back; reader.rows = [];
    const pickTarget = () => byId('rd-target').value;
    back.addEventListener('click', e => {
      const b = e.target.closest('[data-rd]');
      if (e.target === back || (b && b.dataset.rd === 'close')) { closeReader(); return; }
      if (b && b.dataset.rd === 'forget-fixes') { saveJSON(CODE_FIX_KEY, {}); b.parentNode.innerHTML = 'Learned code fixes cleared.'; return; }
      if (b && b.dataset.rd === 'text') {
        const t = pickTarget(), rows = reader.rows;
        closeReader();
        const touched = applyRows(rows, t);
        if (touched) {
          toast(`${rows.length} ${rows.length === 1 ? 'flight' : 'flights'} added to ${touched.length > 1 ? touched.length + ' days' : 'Day ' + (touched[0] + 1)}.${restSplitNote()}`, { tone: 'ok', action: 'Undo', run: undo });
          if (touched.length === 1) openReport(touched[0], null, false);
        }
      }
    });
    byId('rd-file').addEventListener('change', e => { const f = e.target.files && e.target.files[0]; if (f) readImageInto(f, pickTarget()); });
    byId('rd-text').addEventListener('input', e => {
      reader.rows = parseScheduleText(e.target.value);
      const n = reader.rows.length;
      setReaderStatus(n ? `${n} ${n === 1 ? 'flight' : 'flights'} found: ${reader.rows.map(r => `${r.from}–${r.to}${r.off ? ' ' + r.off : ''}`).join(', ')}` : e.target.value.trim() ? 'No flights found yet: each line needs two airport codes and the times.' : '', n ? 'ok' : '');
      byId('rd-apply').disabled = !n;
    });
    const drop = byId('rd-drop');
    drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('is-over'); });
    drop.addEventListener('dragleave', () => drop.classList.remove('is-over'));
    drop.addEventListener('drop', e => {
      e.preventDefault(); drop.classList.remove('is-over');
      const f = [...(e.dataTransfer.files || [])].find(x => x.type.startsWith('image/'));
      if (f) readImageInto(f, pickTarget());
    });
    back.addEventListener('keydown', e => { if (e.key === 'Escape') closeReader(); });
    byId('rd-text').focus();
  }
  function closeReader() { if (reader.el) reader.el.remove(); reader.el = null; }
  function setReaderStatus(msg, tone) {
    const st = byId('rd-status');
    if (st) { st.textContent = msg; st.className = 'rd-status' + (tone ? ' ' + tone : ''); }
  }

  // Ctrl+V a screenshot: it goes straight into the day you are working in
  /* ---------- pasting screenshots anywhere ----------
     Browsers only send a paste reliably to a text box. So when Ctrl+V is pressed outside one, the focus
     first jumps into a hidden paste box; the paste then always arrives, and goes to the target that was
     chosen at that moment (open flight dropdown, open "+" menu, a waiting "Ctrl+V now", or the day you are in). */
  const catcher = document.createElement('textarea');
  catcher.className = 'paste-catcher';
  catcher.setAttribute('aria-hidden', 'true');
  catcher.tabIndex = -1;
  document.body.appendChild(catcher);
  let catcherTarget = null;   // where a paste into the hidden box goes
  let armed = null;           // { target, until }: a menu item is waiting for Ctrl+V

  const isTyping = el => !!el && el !== catcher && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
  const currentPasteTarget = el => {
    if (menuLeg) return `leg:${menuLeg.i}:${menuLeg.j}`;
    if (menuAdd != null) return menuAdd;
    if (armed && armed.until > Date.now()) return armed.target;
    return pasteTarget(el);
  };
  function catchNextPaste(target) {
    catcherTarget = target;
    catcher.value = '';
    catcher.focus({ preventScroll: true });
  }
  // a menu item ("Read screenshot into this leg", "From a screenshot…", "Paste screenshot") waits for Ctrl+V
  function armPaste(target) {
    armed = { target, until: Date.now() + 120000 };
    catchNextPaste(target);
    toast(`Take or copy the screenshot, then press Ctrl+V here to read it into ${dayName(target)}. Esc cancels.`, { tone: 'busy', stay: true, action: 'Open the reader', run: () => { armed = null; openReader(target); } });
  }

  document.addEventListener('keydown', e => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.key.toLowerCase() !== 'v') return;
    if (reader.el || isTyping(document.activeElement)) return;   // a real text box takes the paste itself
    catchNextPaste(currentPasteTarget(document.activeElement));
  }, true);
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && armed) { armed = null; const t = byId('toast'); if (t) t.remove(); } });

  // pictures on the clipboard, wherever the browser puts them (files or items)
  function clipImages(cd) {
    if (!cd) return [];
    const files = [...(cd.files || [])].filter(f => f.type.startsWith('image/'));
    if (files.length) return files;
    return [...(cd.items || [])].filter(it => it.kind === 'file' && it.type.startsWith('image/')).map(it => it.getAsFile()).filter(Boolean);
  }

  document.addEventListener('paste', e => {
    const viaCatcher = e.target === catcher;
    const files = clipImages(e.clipboardData);
    if (!files.length) {
      if (!viaCatcher) return;   // ordinary text pasted into a field: leave it alone
      // pasted text instead of a picture: read it as a schedule if it looks like one
      e.preventDefault();
      const text = e.clipboardData ? e.clipboardData.getData('text') : '';
      const rows = parseScheduleText(text);
      const target = catcherTarget || 'new';
      catcher.blur(); catcherTarget = null; armed = null; closeMenu();
      if (rows.length) {
        const touched = applyRows(rows, target);
        if (touched) toast(`${dayName(target)}: ${rows.length} ${rows.length === 1 ? 'flight' : 'flights'} added from the pasted text.`, { tone: 'ok', action: 'Undo', run: undo });
      } else {
        toast('There is no picture on the clipboard. Copy the screenshot first (Win+Shift+S, or Cmd+Ctrl+Shift+4 on a Mac), then press Ctrl+V.', { tone: 'watch', action: 'Open the reader', run: () => openReader(target), ms: 10000 });
      }
      return;
    }
    e.preventDefault();
    const target = reader.el ? byId('rd-target').value : viaCatcher && catcherTarget ? catcherTarget : currentPasteTarget(e.target);
    if (viaCatcher) catcher.blur();
    catcherTarget = null; armed = null;
    closeMenu();
    readImageInto(files[0], target);
  });

  paintViewTz();
  initTimelineEvents();
  renderSettings();
  renderChain();
  renderTabs();
})();

/*
 * rules.js — duty & rest rules, ported from the Excel "Duty" sheet (Duty_Neu).
 *
 * All times are whole minutes. Clock times are UTC, as typed on the Duty sheet.
 * Absolute times are "minutes since 1970-01-01 00:00 UTC", so a chain that runs
 * over several days keeps real dates instead of Excel's MOD(…,1) clock maths.
 *
 * REF mirrors the "Named Manager values" table on the Reference Tables sheet.
 * Change a limit here and every calculation follows.
 */
(function (root) {
  'use strict';

  const H = 60;
  const DAY = 24 * H;

  const REF = Object.freeze({
    WOCL_Start: 2 * H,            // OMA 7.2 (15) p.7-4
    WOCL_End: 6 * H,              // 06:00 exclusive
    WOCL_Cap: 2 * H,              // OMA 7.4.3.3 p.7-6
    Day_MaxFDP: 13 * H,           // OMA 7.4.3.1 p.7-6
    Night_Start: 22 * H,          // OMA 7.4.5 (7) p.7-7
    Night_End: 5 * H,
    Night_MaxFDP: 11 * H + 45,
    Sector_StartNum: 3,           // OMA 7.4.3.2 p.7-6
    Sector_PerDeduction: 30,
    Sector_Cap: 2 * H,
    Ext_FDP: 1 * H,               // OMA 7.4.5 (1) p.7-7
    Ext_RestAdd: 2 * H,           // OMA 7.4.5 (6) p.7-7: rest after an extended FDP when the crew had full CP rest before it
    Ext_RestAdd_NoCP: 4 * H,      // company policy: rest after an extended FDP without full CP rest before it
    // Extended FDP: most sectors allowed, by how far the FDP reaches into the WOCL (OMA 7.4.5)
    Ext_MaxSectors: 5,            // no WOCL encroachment
    Ext_MaxSectors_WOCL: 4,       // WOCL encroached by up to Ext_WOCL_Limit
    Ext_MaxSectors_WOCL2: 2,      // WOCL encroached by more than Ext_WOCL_Limit
    Ext_WOCL_Limit: 2 * H,
    // Break / split: the break runs from check-out (on-block + 0:15) to the 2nd check-in
    // (off-block - 0:30, any leg type), so on-block to off-block = break + 0:45
    Break_MinGap: 2 * H,          // OMA 7.4.4 (2) p.7-6  (on-block to off-block 2:45)
    Split_MinGap: 3 * H,          // OMA 7.4.9.2 p.7-8   (on-block to off-block 3:45)
    Split_CheckOut: 15,           // check-out before the break
    Split_Report2: 30,            // 2nd check-in before the first leg after the break, every leg type
    Split_MaxLegsAfter: 2,        // at most 2 legs after the break (Positioning not counted)
    MaxDP_Break: 14 * H,          // OMA 7.4.4 (2) p.7-6
    MaxDP_Split: 18 * H,          // OMA 7.4.9.2 p.7-8
    Rest_Home: 12 * H,            // OMA 7.5.1.1 p.7-8
    Rest_Away: 10 * H,            // OMA 7.5.1.2 p.7-8
    Rest_Cap: 18 * H,
    TZR_Threshold: 4,             // OMA 7.5.1.3 p.7-8
    Rest_TZ4: 14 * H,
    TZR_MaxTZ: 12,
    CP_Rest: 2 * H,               // Company policy
    Dep_Ferry: 30,                // Company policy: check-in to departure
    Dep_PAX: 1 * H,
    Dep_Lineage: 1 * H + 30,
    Dep_Positioning: 1 * H,       // no CP rest
    Watch_Threshold: 1 * H,       // status colouring
    Default_TZ: 'AUTO',           // CET in winter, CEST in summer, from each duty's date
    CheckOut: 15,                 // on-block to end of duty
    TZR_HoursPerZone: 8,
    WOCL_StartFactor: 1,
    WOCL_CrossFactor: 0.5,
    ClockTime_InterpretationThreshold: 12 * H
  });

  // Homebase time zone conversion table (Reference Tables A50:B64)
  const TZ_ZONES = Object.freeze([
    { zone: 'HST', offset: -10, note: 'Hawaii' },
    { zone: 'AKST', offset: -9, note: 'Alaska winter' },
    { zone: 'AKDT', offset: -8, note: 'Alaska summer' },
    { zone: 'PST', offset: -8, note: 'US / Canada Pacific winter' },
    { zone: 'PDT', offset: -7, note: 'US / Canada Pacific summer' },
    { zone: 'MST', offset: -7, note: 'US / Canada Mountain winter, Arizona' },
    { zone: 'MDT', offset: -6, note: 'US / Canada Mountain summer' },
    { zone: 'CST-US', offset: -6, note: 'US / Canada Central winter, Mexico City' },
    { zone: 'CDT', offset: -5, note: 'US / Canada Central summer' },
    { zone: 'EST', offset: -5, note: 'US / Canada Eastern winter, Colombia, Peru' },
    { zone: 'EDT', offset: -4, note: 'US / Canada Eastern summer' },
    { zone: 'AST-ATL', offset: -4, note: 'Atlantic / Caribbean' },
    { zone: 'BRT', offset: -3, note: 'Brazil (Sao Paulo)' },
    { zone: 'ART', offset: -3, note: 'Argentina' },
    { zone: 'UTC', offset: 0, note: 'Zulu, no conversion' },
    { zone: 'GMT', offset: 0, note: 'UK winter' },
    { zone: 'WET', offset: 0, note: 'Portugal / Ireland winter' },
    { zone: 'WEST', offset: 1, note: 'Western European Summer' },
    { zone: 'BST', offset: 1, note: 'British Summer Time' },
    { zone: 'WAT', offset: 1, note: 'West Africa (Lagos)' },
    { zone: 'CET', offset: 1, note: 'Central European winter' },
    { zone: 'CEST', offset: 2, note: 'Central European summer' },
    { zone: 'EET', offset: 2, note: 'Eastern European winter' },
    { zone: 'SAST', offset: 2, note: 'South Africa' },
    { zone: 'IST-IL', offset: 2, note: 'Israel winter' },
    { zone: 'EEST', offset: 3, note: 'Eastern European summer' },
    { zone: 'IDT', offset: 3, note: 'Israel summer' },
    { zone: 'TRT', offset: 3, note: 'Turkey' },
    { zone: 'MSK', offset: 3, note: 'Moscow' },
    { zone: 'AST-ARB', offset: 3, note: 'Saudi Arabia / Qatar / Kuwait / Bahrain' },
    { zone: 'EAT', offset: 3, note: 'East Africa (Nairobi)' },
    { zone: 'GST', offset: 4, note: 'UAE / Oman' },
    { zone: 'PKT', offset: 5, note: 'Pakistan' },
    { zone: 'IST', offset: 5.5, note: 'India' },
    { zone: 'NPT', offset: 5.75, note: 'Nepal' },
    { zone: 'BDT', offset: 6, note: 'Bangladesh' },
    { zone: 'ICT', offset: 7, note: 'Thailand / Vietnam' },
    { zone: 'WIB', offset: 7, note: 'Indonesia west (Jakarta)' },
    { zone: 'SGT', offset: 8, note: 'Singapore / Malaysia' },
    { zone: 'HKT', offset: 8, note: 'Hong Kong / Macau' },
    { zone: 'CST-CN', offset: 8, note: 'China' },
    { zone: 'PHT', offset: 8, note: 'Philippines' },
    { zone: 'AWST', offset: 8, note: 'Australia west (Perth)' },
    { zone: 'JST', offset: 9, note: 'Japan' },
    { zone: 'KST', offset: 9, note: 'Korea' },
    { zone: 'ACST', offset: 9.5, note: 'Australia central winter (Darwin, Adelaide)' },
    { zone: 'AEST', offset: 10, note: 'Australia east winter (Sydney, Brisbane)' },
    { zone: 'AEDT', offset: 11, note: 'Australia east summer (Sydney)' },
    { zone: 'NZST', offset: 12, note: 'New Zealand winter' },
    { zone: 'NZDT', offset: 13, note: 'New Zealand summer' }
  ]);

  const DEP_TYPES = Object.freeze(['Ferry', 'PAX', 'Lineage', 'Positioning']);
  const TZ_OPTIONS = Object.freeze(['Less than 4', '4', '5', '6', '7', '8', '9', '10', '11', '12']);

  const mod = (a, n = DAY) => ((a % n) + n) % n;

  /* ---------- input parsing ---------- */

  // "0930", "9:30", "09:30" -> 570. Empty -> null. Invalid -> NaN.
  function parseHM(s) {
    if (s == null) return null;
    const t = String(s).trim();
    if (!t) return null;
    const m = t.match(/^(\d{1,2}):?(\d{2})$/);
    if (!m) return NaN;
    const h = +m[1], mi = +m[2];
    if (h > 23 || mi > 59) return NaN;
    return h * H + mi;
  }

  // "2026-10-18" -> minutes at 00:00 UTC that day
  function dateToAbs(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
    if (!m) return null;
    return Date.UTC(+m[1], +m[2] - 1, +m[3]) / 60000;
  }

  // first absolute time >= `after` whose clock time is `tod`
  function nextAt(after, tod) {
    let a = Math.floor(after / DAY) * DAY + tod;
    while (a < after) a += DAY;
    return a;
  }

  /* ---------- VJ_ functions ---------- */

  // Central European summer time: last Sunday of March 01:00 UTC to last Sunday of October 01:00 UTC
  function lastSunday(year, month) {          // month 1-12, result in minutes (UTC midnight)
    const d = new Date(Date.UTC(year, month, 0));
    d.setUTCDate(d.getUTCDate() - d.getUTCDay());
    return d.getTime() / 60000;
  }
  function isCEST(abs) {
    const y = new Date(abs * 60000).getUTCFullYear();
    return abs >= lastSunday(y, 3) + H && abs < lastSunday(y, 10) + H;
  }
  // 'AUTO' → CET or CEST for that moment; any other zone is used as it is
  const resolveZone = (zone, abs) => (!zone || zone === 'AUTO') ? (isCEST(abs) ? 'CEST' : 'CET') : zone;

  // VJ_UTCOffset
  function utcOffset(zone) {
    const z = TZ_ZONES.find(t => t.zone === (zone || REF.Default_TZ));
    return z ? z.offset : null;
  }

  // VJ_ToLocal
  const toLocal = (utcTod, offsetHours) => mod(utcTod + offsetHours * H);

  // VJ_ClockDiff: signed difference of two clock times, read within ±12 h
  function clockDiff(later, earlier) {
    const d = mod(later - earlier);
    return d > REF.ClockTime_InterpretationThreshold ? d - DAY : d;
  }

  // VJ_WOCLOverlap (local clock times, including the next-day window)
  function woclOverlap(start, end) {
    const e = end < start ? end + DAY : end;
    return Math.max(0, Math.min(e, REF.WOCL_End) - Math.max(start, REF.WOCL_Start)) +
           Math.max(0, Math.min(e, REF.WOCL_End + DAY) - Math.max(start, REF.WOCL_Start + DAY));
  }

  const startsInWocl = s => s >= REF.WOCL_Start && s < REF.WOCL_End;

  // VJ_WOCLDed: 100 % when the FDP starts in the WOCL, otherwise 50 %, capped
  function woclDed(start, end) {
    const f = startsInWocl(start) ? REF.WOCL_StartFactor : REF.WOCL_CrossFactor;
    return Math.min(REF.WOCL_Cap, woclOverlap(start, end) * f);
  }

  // VJ_SectorDed
  const sectorDed = n =>
    Math.min(REF.Sector_Cap, Math.max(0, n - (REF.Sector_StartNum - 1)) * REF.Sector_PerDeduction);

  const inNight = s => s >= REF.Night_Start || s < REF.Night_End;

  // VJ_MaxFDP. Rounded down to the whole minute, so a 50 % WOCL deduction
  // never produces a limit that is half a minute too generous.
  function maxFdp(start, end, sectors, ext) {
    let m = REF.Day_MaxFDP - woclDed(start, end) - sectorDed(sectors) + (ext ? REF.Ext_FDP : 0);
    if (ext && inNight(start)) m = Math.min(m, REF.Night_MaxFDP);
    return Math.floor(m + 1e-9);
  }

  // VJ_BreakType: the break (check-out to 2nd check-in, i.e. without the 0:15 and 0:30) makes it a Split, a Break, or neither
  function breakType(gap) {
    if (gap >= REF.Split_MinGap) return 'Split';
    if (gap >= REF.Break_MinGap) return 'Break';
    return null;
  }
  // VJ_MaxDP
  const maxDp = type => type === 'Split' ? REF.MaxDP_Split : type === 'Break' ? REF.MaxDP_Break : null;

  // VJ_TZRCheck
  function tzrCheck(tz) {
    if (tz == null || tz === '') return '- - -';
    if (tz === 'Less than 4') return 'No';
    const n = Number(tz);
    if (!Number.isFinite(n) || n < 0) return 'CHECK TZ ENTRY';
    return n >= REF.TZR_Threshold ? 'TZR - rest applied' : 'No';
  }

  const tzrApplies = tzr => String(tzr).slice(0, 3) === 'TZR';
  const tzrAtHome = (hb, tzr) => tzrApplies(tzr) && hb;   // VJ_TZRAtHome

  // VJ_RestFloor. Returns minutes, or the text "Set Max TZ".
  function restFloor(hb, tzr, maxTz) {
    if (tzrApplies(tzr) && hb) {
      const n = Number(maxTz);
      return maxTz !== '' && maxTz != null && Number.isFinite(n) ? n * REF.TZR_HoursPerZone * H : 'Set Max TZ';
    }
    if (tzrApplies(tzr)) return REF.Rest_TZ4;
    return hb ? REF.Rest_Home : REF.Rest_Away;
  }

  // VJ_RestNeed
  // extAdd: rest added after an extended FDP (2:00 after full CP rest, otherwise 4:00)
  function restNeed(duty, hb, ext, tzr, maxTz, extAdd) {
    const floor = restFloor(hb, tzr, maxTz);
    if (typeof floor === 'string') return floor;
    const rest = Math.max(duty, floor) + (ext ? (extAdd != null ? extAdd : REF.Ext_RestAdd) : 0);
    return tzrAtHome(hb, tzr) ? rest : Math.min(rest, REF.Rest_Cap);
  }

  // VJ_CPEligible / VJ_CPR: CP is added, but rest + CP never exceeds Rest_Cap.
  // computeDuty skips it after a Positioning-only duty.
  const cpEligible = (hb, tzr, depType) =>
    depType === 'Positioning' || tzrAtHome(hb, tzr) ? 0 : REF.CP_Rest;
  const cpr = (rest, hb, tzr, depType) =>
    Math.max(0, Math.min(cpEligible(hb, tzr, depType), REF.Rest_Cap - rest));

  // VJ_DepOffset
  function depOffset(type) {
    switch (type) {
      case 'Ferry': return REF.Dep_Ferry;
      case 'Lineage': return REF.Dep_Lineage;
      case 'Positioning': return REF.Dep_Positioning;
      default: return REF.Dep_PAX;
    }
  }

  // Departure types whose check-in is fixed relative to leg 1's off-block
  const LOCKED_TYPES = Object.freeze(['Ferry', 'PAX', 'Positioning']);
  const isLockedType = t => LOCKED_TYPES.includes(t);

  // VJ_Status. buffer = null when there is no next check-in to test against.
  // dpMargin is only given for a split duty (Max DP - duty).
  // sectorsOver = an extended FDP with more sectors than its WOCL band allows.
  function status(fdp, max, buffer, dpMargin, sectorsOver) {
    const dpOver = dpMargin != null && dpMargin < 0;
    const secOver = !!sectorsOver;
    const fdpOver = fdp > max || dpOver || secOver;
    const fdpWatch = max - fdp < REF.Watch_Threshold || (dpMargin != null && dpMargin < REF.Watch_Threshold);
    const has = buffer != null;
    const restShort = has && buffer < 0;
    const restWatch = has && buffer < REF.Watch_Threshold;
    const what = [fdp > max && 'FDP', dpOver && 'DP', secOver && 'SECTORS'].filter(Boolean).join(' & ') || 'FDP';
    if (fdpOver && restShort) return what + ' & REST';
    if (dpOver || secOver) return 'EXCEEDS ' + what;
    if (fdpOver) return 'EXCEEDS LIMIT';
    if (restShort) return 'REST SHORT';
    if (fdpWatch && restWatch) return 'Observe Duty & Rest';
    if (fdpWatch) return 'Observe Duty';
    if (restWatch) return 'Observe Rest';
    return 'OK';
  }

  /* ---------- airports, distances and leg estimates ---------- */

  // Leg-time estimate settings (adjustable on the page)
  const ESTIMATE = Object.freeze({
    speedKt: 450,      // average block speed for the great-circle distance
    allowance: 20,     // taxi out/in + climb/descent, added to every leg
    turnaround: 90,    // standard turnaround between legs
    roundTo: 5         // estimates are rounded up to 5 minutes
  });

  let AIRPORTS = null;
  function airportIndex() {
    if (AIRPORTS) return AIRPORTS;
    AIRPORTS = new Map();
    const raw = root.AIRPORT_DATA || '';
    const iata = new Map();
    raw.split('\n').forEach(line => {
      const p = line.split('|');
      if (p.length < 9) return;
      const a = { icao: p[0], iata: p[1], lat: +p[2], lon: +p[3], std: +p[4], tz: p[5], name: p[6], city: p[7], country: p[8] };
      AIRPORTS.set(a.icao, a);
      if (a.iata && !iata.has(a.iata)) iata.set(a.iata, a);
    });
    iata.forEach((a, code) => { if (!AIRPORTS.has(code)) AIRPORTS.set(code, a); });
    return AIRPORTS;
  }
  // ICAO (EDDB) or IATA (BER) -> airport, or null
  function airport(code) {
    const c = String(code || '').trim().toUpperCase();
    if (c.length < 3) return null;
    return airportIndex().get(c) || null;
  }

  // Airports whose ICAO code starts with `prefix` (alphabetical), for suggestions while typing
  let ICAO_LIST = null;
  function searchIcao(prefix, n) {
    const q = String(prefix || '').trim().toUpperCase();
    if (!q) return [];
    if (!ICAO_LIST) {
      ICAO_LIST = [...new Set(airportIndex().values())].filter(a => /^[A-Z0-9]{4}$/.test(a.icao)).sort((a, b) => a.icao < b.icao ? -1 : a.icao > b.icao ? 1 : 0);
    }
    let lo = 0, hi = ICAO_LIST.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (ICAO_LIST[mid].icao < q) lo = mid + 1; else hi = mid; }
    const out = [];
    for (let k = lo; k < ICAO_LIST.length && out.length < (n || 8) && ICAO_LIST[k].icao.startsWith(q); k++) out.push(ICAO_LIST[k]);
    return out;
  }

  // Great-circle distance in nautical miles
  function distanceNm(a, b) {
    const rad = Math.PI / 180, Rnm = 3440.065;
    const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
    return 2 * Rnm * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  function estimateBlock(nm, est) {
    const e = est || ESTIMATE;
    const raw = nm / Math.max(1, e.speedKt) * H + e.allowance;
    return Math.ceil(raw / e.roundTo) * e.roundTo;
  }

  // Winter (standard-time) difference between two airports, in hours, the short way round
  function tzDifference(a, b) {
    const d = Math.abs(a.std - b.std);
    return Math.min(d, 24 - d);
  }
  // Hours -> the Duty sheet's "Time zones crossed" options
  function tzOption(hours) {
    return hours < REF.TZR_Threshold ? 'Less than 4' : String(Math.min(REF.TZR_MaxTZ, Math.ceil(hours - 1e-9)));
  }

  /* ---------- one duty (one row of the Duty sheet) ---------- */

  // day.legs[*].off / .on and day.ci may be blank: blank means "calculate it".
  //   check-in  = leg 1 off-block - departure offset   (or typed)
  //   leg 1 off = check-in + departure offset          (if check-in typed)
  //   leg n off = previous on-block + turnaround
  //   on-block  = off-block + estimated block time from the airport codes
  function computeDuty(day, est) {
    const e = Object.assign({}, ESTIMATE, est || {});
    const r = { errors: [], warnings: [], alerts: [], complete: false };
    r.dateAbs = dateToAbs(day.date);
    if (r.dateAbs == null) { r.errors.push('Set a date for this duty.'); return r; }

    const legs = (day.legs || []).map(l => {
      const from = airport(l.from), to = airport(l.to);
      const nm = from && to ? distanceNm(from, to) : null;
      return {
        type: l.type, fromCode: (l.from || '').trim().toUpperCase(), toCode: (l.to || '').trim().toUpperCase(),
        from, to, nm, est: nm != null ? estimateBlock(nm, e) : null,
        off: parseHM(l.off), on: parseHM(l.on), turn: parseHM(l.turn)
      };
    });
    legs.forEach((l, j) => {
      if (Number.isNaN(l.off)) r.errors.push(`Leg ${j + 1}: off-block must be HH:MM.`);
      if (Number.isNaN(l.on)) r.errors.push(`Leg ${j + 1}: on-block must be HH:MM.`);
      if (Number.isNaN(l.turn)) r.errors.push(`Leg ${j + 1}: turnaround must be H:MM.`);
      if (l.fromCode && !l.from) r.warnings.push(`Leg ${j + 1}: airport ${l.fromCode} not found.`);
      if (l.toCode && !l.to) r.warnings.push(`Leg ${j + 1}: airport ${l.toCode} not found.`);
      if (l.fromCode && l.fromCode === l.toCode) r.warnings.push(`Leg ${j + 1} departs and arrives at ${l.fromCode}: check the airport codes.`);
      if (j > 0 && legs[j - 1].toCode && l.fromCode && legs[j - 1].toCode !== l.fromCode) {
        r.warnings.push(`Leg ${j + 1} departs ${l.fromCode} but leg ${j} arrived at ${legs[j - 1].toCode}.`);
      }
    });
    r.firstType = legs.length ? legs[0].type : null;

    // Check-in. For Ferry, PAX and Positioning it is locked to leg 1:
    // check-in = leg 1 off-block - the fixed report time, always.
    // A typed check-in on a locked type is a custom (e.g. longer) report: the departure stays put.
    r.ciLocked = legs.length > 0 && isLockedType(legs[0].type);
    const ciIn = parseHM(day.ci);
    if (Number.isNaN(ciIn)) r.errors.push('Check-in must be HH:MM.');
    r.ciAuto = false;
    r.ciCustom = false;
    r.ci = null;
    // Extra report (maintenance etc.): minutes added before the standard report time.
    // The check-in then follows leg 1 when the departure moves.
    const extra = Number(day.ciExtra);
    r.ciExtra = Number.isFinite(extra) && extra !== 0 && String(day.ciExtra == null ? '' : day.ciExtra).trim() !== '' ? Math.round(extra) : 0;
    if (!(r.ciExtra && !Number.isFinite(ciIn) && legs.length && Number.isFinite(legs[0].off))) r.ciExtra = 0;
    if (Number.isFinite(day._ciAbs)) {
      r.ci = day._ciAbs;   // a trial check-in (earliest check-in search); the legs carry their own times
      r.ciCustom = true;
      r.ciExtra = 0;
    } else if (r.ciExtra) {
      r.ciCustom = true;
      r.ci = r.dateAbs + legs[0].off - depOffset(legs[0].type) - r.ciExtra;
    } else if (r.ciLocked && Number.isFinite(ciIn) && Number.isFinite(legs[0].off)) {
      r.ciCustom = true;
      r.ci = r.dateAbs + legs[0].off - clockDiff(legs[0].off, ciIn);
    } else if (Number.isFinite(ciIn)) {
      r.ci = r.dateAbs + ciIn;
    } else if (legs.length && Number.isFinite(legs[0].off)) {
      r.ci = r.dateAbs + legs[0].off - depOffset(legs[0].type);
      r.ciAuto = true;
    }

    // Duty type: Standard, Extension or Split duty (split never uses the extension)
    r.dutyTypeAsked = day.dutyType || (day.ext ? 'ext' : 'std');
    let split = null;
    if (r.dutyTypeAsked === 'split') {
      if (legs.length < 2) {
        r.alerts.push('Split duty needs at least two legs: add the leg after the break. Calculated as a standard duty.');
      } else {
        const k = Math.max(0, Math.min(legs.length - 2, Number.isInteger(+day.breakAfter) ? +day.breakAfter : 0));
        split = { k, mode: e.ci2Mode === 'typed' ? 'typed' : 'locked', ci2: null, ci2Auto: false, ci2Custom: false, locked: false };
      }
    }
    const ci2In = parseHM(day.ci2);
    if (split && Number.isNaN(ci2In)) r.errors.push('2nd check-in must be HH:MM.');

    // Place every leg on the timeline after the one before it, filling blanks
    let prevOn = null;
    r.legTimes = legs.map((l, j) => {
      const before = prevOn;
      let off = null, offAuto = false, on = null, onAuto = false;
      if (split && j === split.k + 1 && prevOn != null) {
        // first leg after the break: the 2nd check-in sits between the two parts, 0:30 before it (every leg type)
        const rep = REF.Split_Report2;
        split.locked = split.mode === 'locked';   // 0:30 before the leg, for every leg type
        let ci2 = null;
        if (!split.locked && Number.isFinite(ci2In)) ci2 = nextAt(prevOn - 3 * H, ci2In);
        if (Number.isFinite(l.off)) off = nextAt(ci2 != null ? ci2 : prevOn, l.off);
        else if (Number.isFinite(l.turn)) { off = prevOn + l.turn; offAuto = true; }
        else if (ci2 != null) { off = ci2 + rep; offAuto = true; }
        else { off = prevOn + e.turnaround; offAuto = true; }   // standard turnaround: the page asks before stretching it to a Split
        if (split.locked) {
          if (Number.isFinite(ci2In)) { ci2 = off - clockDiff(mod(off), ci2In); split.ci2Custom = true; }
          else ci2 = off - rep;
        } else if (ci2 == null) { ci2 = off - rep; split.ci2Auto = true; }
        split.ci2 = ci2;
      } else if (Number.isFinite(l.off)) {
        const after = j === 0 ? (r.ci != null && !r.ciAuto && !r.ciCustom ? r.ci : r.dateAbs) : prevOn;
        if (after != null) off = nextAt(after, l.off);
      } else if (j === 0 && r.ci != null) {
        off = r.ci + depOffset(l.type); offAuto = true;
      } else if (j > 0 && prevOn != null) {
        // turnaround: typed for this leg, or the standard one
        off = prevOn + (Number.isFinite(l.turn) ? l.turn : e.turnaround); offAuto = true;
      }
      if (off != null) {
        if (Number.isFinite(l.on)) on = nextAt(off, l.on);
        else if (l.est != null) { on = off + l.est; onAuto = true; }
      }
      prevOn = on;
      const ground = j > 0 && off != null && before != null ? off - before : null;
      return { off, on, offAuto, onAuto, block: off != null && on != null ? on - off : null, nm: l.nm, est: l.est, ground, from: l.from, to: l.to };
    });

    const placed = r.legTimes.filter(t => t.off != null && t.on != null);
    // Sectors = legs flown, Positioning legs not counted
    r.posLegs = legs.filter((l, j) => l.type === 'Positioning' && r.legTimes[j].off != null && r.legTimes[j].on != null).length;
    r.sectorsAuto = placed.length - r.posLegs;
    r.sectors = r.sectorsAuto;
    r.legsCount = legs.length;
    // Sectors can be typed in the chain table; blank = legs without Positioning
    const secIn = String(day.sectors == null ? '' : day.sectors).trim();
    if (secIn !== '') {
      const n = Number(secIn);
      if (Number.isInteger(n) && n >= 0) {
        r.sectors = n;
        r.sectorsManual = true;
        if (n !== r.sectorsAuto) r.warnings.push(`Sectors set to ${n} (${r.sectorsAuto} counted from the legs): the sector deduction uses ${n}. Clear Sectors to count the legs again.`);
      } else {
        r.errors.push('Sectors must be a whole number.');
      }
    }

    // Time zones crossed: typed, or the winter-time difference between the
    // first departure and the last arrival airport
    r.tzAuto = !day.tz;
    const firstApt = legs.length ? legs[0].from : null;
    const lastApt = legs.length ? legs[legs.length - 1].to : null;
    if (firstApt && lastApt) {
      r.tzDiff = tzDifference(firstApt, lastApt);
      r.tzPair = firstApt.icao + ' → ' + lastApt.icao;
    }
    if (day.tz) r.tzCrossed = day.tz;
    else if (r.tzDiff != null) r.tzCrossed = tzOption(r.tzDiff);
    else {
      r.tzCrossed = 'Less than 4';
      if (legs.length) r.warnings.push('Time zones crossed assumed less than 4: enter both airport codes to check it.');
    }
    r.tzr = tzrCheck(r.tzCrossed);
    r.woclTzAuto = !day.woclTz || day.woclTz === 'AUTO';
    r.woclTz = resolveZone(day.woclTz || REF.Default_TZ, r.ci != null ? r.ci : r.dateAbs + 12 * H);
    // WOCL acclimatisation override from the operator rule supplied with the website:
    // within the 3-zone home-base band use home-base time; beyond it use home-base
    // time for the first 48 h, then local time. The two UI confirmations deliberately
    // make the change explicit rather than inferring crew history from an incomplete chain.
    r.woclLocal = !!day.woclAcclimatized;
    r.woclAcclimatized = !!day.woclAcclimatized;
    r.hb = !!day.hb;
    r.ext = (day.dutyType || (day.ext ? 'ext' : 'std')) === 'ext';
    r.maxTz = day.maxTz === '' || day.maxTz == null ? '' : Number(day.maxTz);

    if (r.ci == null || !placed.length || r.errors.length) return r;
    const missing = r.legTimes.findIndex(t => t.off == null || t.on == null);
    if (missing >= 0) {
      r.warnings.push(`Leg ${missing + 1} needs times: enter both airport codes or the off- and on-block.`);
      return r;
    }

    if (!r.ciAuto && !r.legTimes[0].offAuto) {
      const report = r.legTimes[0].off - r.ci;
      if (report < 0) r.warnings.push('Check-in is after leg 1 off-block.');
      else if (report < depOffset(legs[0].type)) {
        r.warnings.push(`Report time ${fmtDur(report)} is shorter than the ${fmtDur(depOffset(legs[0].type))} for ${legs[0].type}.`);
      }
    }
    r.report = r.legTimes[0].off - r.ci;
    if (placed.some(p => p.block > 12 * H)) r.warnings.push('A leg is over 12 hours block. Check the times.');
    // a time earlier than the one before it is read as the next day; flag it when the gap gets long
    r.legTimes.forEach((t, j) => {
      if (j > 0 && t.ground != null && t.ground > 12 * H) {
        r.warnings.push(`Leg ${j + 1} departs ${fmtDur(t.ground)} after leg ${j} lands, so its off-block is read as the next day. Check the time.`);
      }
    });

    r.on = placed[placed.length - 1].on;
    r.utcOffset = utcOffset(r.woclTz);
    // When acclimatised under the supplied WOCL rule, use the departure airport's
    // actual local UTC offset (including DST where an IANA time zone is available).
    if (r.woclLocal && firstApt) {
      const when = new Date(r.ci * 60000);
      let localOff = null;
      if (firstApt.tz) {
        try {
          const parts = new Intl.DateTimeFormat('en-CA', { timeZone: firstApt.tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(when);
          const q = {}; parts.forEach(x => { q[x.type] = x.value; });
          localOff = (Date.UTC(+q.year, +q.month - 1, +q.day, +q.hour % 24, +q.minute) - when.getTime()) / 3600000;
        } catch (e) { localOff = null; }
      }
      if (localOff == null && Number.isFinite(firstApt.std)) localOff = firstApt.std;
      if (localOff != null) { r.utcOffset = localOff; r.woclTz = firstApt.tz || ('LOCAL UTC' + (localOff >= 0 ? '+' : '') + localOff); r.woclTzAuto = false; }
    }
    r.localStart = toLocal(mod(r.ci), r.utcOffset);
    r.localEnd = toLocal(mod(r.on), r.utcOffset);
    r.woclOverlap = woclOverlap(r.localStart, r.localEnd);
    r.woclDed = woclDed(r.localStart, r.localEnd);
    r.woclFlag = r.woclOverlap <= 0 ? 'No' : startsInWocl(r.localStart) ? 'YES starts' : 'YES crosses';

    // Check-out 0:15 after the last on-block. Only a duty made up entirely of Positioning legs has no check-out;
    // once a PAX, Ferry or Lineage leg is flown, the duty gets its check-out even when it ends with Positioning.
    r.lastType = legs[legs.length - 1].type;
    r.posOnly = legs.every(l => l.type === 'Positioning');
    r.checkOutNormal = r.posOnly ? 0 : REF.CheckOut;
    r.checkOut = r.checkOutNormal;
    r.coNormal = r.on + r.checkOutNormal;
    const coIn = parseHM(day.checkout);
    if (Number.isNaN(coIn)) r.errors.push('Check-out must be HH:MM.');
    r.coMandatory = !!day.checkoutMandatory;
    r.coCustom = false;
    r.co = r.coNormal;
    if (Number.isFinite(coIn)) {
      const typed = nextAt(r.on, coIn);
      if (typed >= r.coNormal) { r.co = typed; r.coCustom = typed !== r.coNormal; }
      else r.warnings.push('Check-out cannot be earlier than the normal check-out.');
    }
    r.lateCheckout = Math.max(0, r.co - r.coNormal);
    // Late check-out for a mandatory operational need: the full CP rest is given from the late check-out.
    // Any other late check-out comes off the CP rest (rest block below).
    r.coOps = r.coMandatory && r.lateCheckout > 0;
    r.duty = r.co - r.ci;
    r.fdp = r.on - r.ci;

    // Split duty: FDP = both parts, the break left out; duty (whole span) against Max DP
    r.split = split;
    r.splitValid = false;
    if (split) {
      const t2 = r.legTimes[split.k + 1];
      split.ob1 = r.legTimes[split.k].on;
      split.co1 = split.ob1 + REF.Split_CheckOut;     // check-out before the break
      split.gap = split.ci2 - split.co1;               // the break: check-out to 2nd check-in
      split.ground = t2.off - split.ob1;               // on-block to off-block (break + 0:45 with the standard times)
      split.counted = split.ground;
      split.type = breakType(split.gap);
      split.report = t2.off - split.ci2;
      const rep = REF.Split_Report2;
      if (split.report < 0) r.warnings.push(`2nd check-in is after leg ${split.k + 2} off-block.`);
      else if (!split.ci2Auto && split.report < rep) {
        r.warnings.push(`2nd report time ${fmtDur(split.report)} is shorter than the ${fmtDur(rep)} after a break.`);
      }
      if (split.type) {
        r.splitValid = true;
        r.breakType = split.type;
        r.gap = split.gap;
        r.gapCounted = split.counted;
        r.ci2 = split.ci2;
        r.fdp1 = split.ob1 - r.ci;
        r.fdp2 = r.on - split.ci2;
        r.fdp = r.fdp1 + r.fdp2;
        r.maxDp = maxDp(split.type);
        r.dpMargin = r.maxDp - r.duty;
      } else {
        r.alerts.push(`The break of ${fmtDur(split.gap)} (check-out ${fmtClock(split.co1)} to 2nd check-in ${fmtClock(split.ci2)}) is too short for a split duty: ` +
          `it needs ${fmtDur(REF.Break_MinGap)} for a Break or ${fmtDur(REF.Split_MinGap)} for a Split (on-block to off-block ${fmtDur(REF.Break_MinGap + REF.Split_CheckOut + REF.Split_Report2)} / ${fmtDur(REF.Split_MinGap + REF.Split_CheckOut + REF.Split_Report2)}). Calculated as a standard duty.`);
      }
    }
    r.dutyType = r.splitValid ? 'split' : r.dutyTypeAsked === 'ext' ? 'ext' : 'std';
    // Split duty: at most 2 legs after the break (Positioning not counted)
    r.legsAfterBreak = null;
    r.splitLegsOver = false;
    if (r.splitValid) {
      r.legsAfterBreak = legs.filter((l, j) => j > split.k && l.type !== 'Positioning').length;
      r.splitLegsOver = r.legsAfterBreak > REF.Split_MaxLegsAfter;
    }
    r.baseMax = REF.Day_MaxFDP;
    r.sectorDed = sectorDed(r.sectors);
    r.maxFdp = maxFdp(r.localStart, r.localEnd, r.sectors, r.ext);
    r.margin = r.maxFdp - r.fdp;
    // Extended FDP: sector limit by WOCL encroachment (none 5, up to 2:00 → 4, more than 2:00 → 2)
    r.sectorLimit = null;
    r.sectorsOver = false;
    if (r.ext) {
      r.sectorLimit = r.woclOverlap > REF.Ext_WOCL_Limit ? REF.Ext_MaxSectors_WOCL2
        : r.woclOverlap > 0 ? REF.Ext_MaxSectors_WOCL : REF.Ext_MaxSectors;
      r.sectorsOver = r.sectors > r.sectorLimit;
    }
    r.marginNoExt = Math.floor(r.baseMax - r.woclDed - r.sectorDed + 1e-9) - r.fdp;

    // Rest added after an extension: typed (+2:00 / +4:00), or worked out from the rest before this duty in computeChain
    const xr = String(day.extRest == null ? '' : day.extRest).trim();
    r.extRestAuto = xr !== '2' && xr !== '4';
    r.extRestAdd = xr === '2' ? REF.Ext_RestAdd : xr === '4' ? REF.Ext_RestAdd_NoCP
      : Number.isFinite(day._extRestAuto) ? day._extRestAuto : REF.Ext_RestAdd_NoCP;
    r.extRestWhy = day._extRestWhy || (r.extRestAuto ? 'no rest before this duty in the chain' : 'set by hand');
    const need = restNeed(r.duty, r.hb, r.ext, r.tzr, r.maxTz, r.extRestAdd);
    if (typeof need === 'string') {
      r.restError = need;
      r.warnings.push('TZR applies at homebase: enter Max TZ crossed to get the rest.');
    } else {
      r.restNeed = need;
      r.eciMin = r.co + need;                         // Y: Earliest CI (min rest)
      // Company policy rest: 2:00, rest + CP never over 18:00, none after a Positioning-only duty
      // (it depends on today's duty, not on the next day's departure type).
      // CP rest is there to buffer a late check-out, so a late C/O is taken off it:
      //   Rest given = legal rest (duty incl. late C/O) + CP rest − late C/O
      // Up to 2:00 late, the earliest check-in stays where the normal check-out would have put it.
      // The legal minimum rest always runs from the actual check-out, so it is never cut.
      // Late C/O for a mandatory operational need: the full CP rest, counted from the late check-out.
      r.cpFull = r.posOnly ? 0 : cpr(need, r.hb, r.tzr, '');
      r.cpBase = r.cpFull;                            // same value under its earlier name
      r.cpCut = r.coOps ? 0 : Math.min(r.cpFull, r.lateCheckout);
      r.cp = r.cpFull - r.cpCut;
      r.eciCp = r.eciMin + r.cp;                      // Z: Earliest CI w/ CP
    }
    r.complete = true;
    return r;
  }

  /* ---------- the chain: links each duty's rest to the next check-in ---------- */

  // Was the rest before duty i at least minimum rest + CP? (null when there is no duty before it)
  const fullCpBefore = (out, i) => {
    const p = i > 0 ? out[i - 1] : null;
    return p && p.complete && p.buffer != null ? p.buffer >= 0 : null;
  };
  function computeChain(days, est) {
    const out = days.map(d => computeDuty(d, est));
    out.forEach((r0, i) => {
      // extension rest: +2:00 after full CP rest the duty before, otherwise +4:00
      if (r0.complete && r0.ext && r0.extRestAuto) {
        const full = fullCpBefore(out, i);
        if (full !== null) {
          out[i] = computeDuty(Object.assign({}, days[i], {
            _extRestAuto: full ? REF.Ext_RestAdd : REF.Ext_RestAdd_NoCP,
            _extRestWhy: full ? 'full CP rest before this duty' : 'no full CP rest before this duty'
          }), est);
        }
      }
      const r = out[i];
      const next = out[i + 1];
      r.depType = next ? (next.firstType || 'PAX') : (days[i].nextType || 'PAX');   // AA
      r.depFromNext = !!next;
      if (r.complete && r.eciMin != null) {
        r.eciApplied = r.eciCp;                                                      // AB
        r.earliestDep = r.eciApplied + depOffset(r.depType);                         // AC
        if (next && next.ci != null) {
          r.schedCi = next.ci;                                                       // AD
        } else if (!next) {
          const tod = parseHM(days[i].nextCi);
          if (Number.isFinite(tod)) r.schedCi = r.eciApplied + clockDiff(tod, mod(r.eciApplied));
        }
        if (r.schedCi != null) {
          r.buffer = r.schedCi - r.eciApplied;                                       // AE
          r.restAvailable = r.schedCi - r.co;
        }
      }
      if (r.complete) r.status = status(r.fdp, r.maxFdp, r.buffer == null ? null : r.buffer, r.splitValid ? r.dpMargin : null, r.sectorsOver || r.splitLegsOver);
    });
    return out;
  }

  /* ---------- latest on-block (the Excel "solve for latest on-block") ---------- */

  // For duty i, the latest on-block of its LAST leg that keeps
  //   duty:    FDP within Max FDP (Max FDP is re-worked for every try, so WOCL is included)
  //   rest:    the next check-in at or after the earliest legal check-in (min rest + CP)
  //   binding: whichever of the two comes first
  // Each is { t } (absolute minutes); { none: true, t } when even the earliest on-block fails, where t is the
  // on-block the limit would need (before the last leg's off-block, so not reachable with this departure);
  // or { t, open: true } when there is no limit within 24 h. rest is null when there is no next check-in.
  function latestOnBlocks(days, i, est) {
    // day i only depends on itself and the next check-in, so only those two are worked out
    const pair = days.slice(i, i + 2);
    if (i > 0) {
      const self = computeChain(days.slice(i - 1, i + 1), est)[1];
      if (self && self.ext && self.extRestAuto) pair[0] = Object.assign({}, pair[0], { _extRestAuto: self.extRestAdd, _extRestWhy: self.extRestWhy });
    }
    const base = computeChain(pair, est)[0];
    if (!base || !base.complete) return null;
    const lastJ = days[i].legs.length - 1;
    const off = base.legTimes[lastJ].off;
    const hmS = t => { const m = mod(Math.round(t)); return String(Math.floor(m / H)).padStart(2, '0') + ':' + String(m % H).padStart(2, '0'); };
    const d0 = pair[0];
    const evalAt = T => {
      const legs = d0.legs.slice();
      legs[lastJ] = Object.assign({}, legs[lastJ], { on: hmS(T) });
      return computeChain([Object.assign({}, d0, { legs })].concat(pair.slice(1)), est)[0];
    };
    // limitOf(r) = the on-block at which that limit is reached, used when no on-block works
    const search = (test, limitOf) => {
      let lo = off + 1, hi = off + DAY - 1;
      if (!test(evalAt(lo))) { const r0 = evalAt(lo); const t = r0.complete && limitOf ? limitOf(r0) : null; return { none: true, t: Number.isFinite(t) ? Math.floor(t) : null }; }
      if (test(evalAt(hi))) return { t: hi, open: true };
      while (hi - lo > 1) {
        const mid = Math.floor((lo + hi) / 2);
        if (test(evalAt(mid))) lo = mid; else hi = mid;
      }
      return { t: lo };
    };
    const fdp = search(r => r.complete && r.fdp <= r.maxFdp, r => r.ci + r.maxFdp + (r.splitValid ? r.gap : 0));
    // split duty: the duty period also has to stay within Max DP
    const dp = base.splitValid ? search(r => r.complete && (r.dpMargin == null || r.dpMargin >= 0), r => r.ci + r.maxDp - r.checkOut) : null;
    // the earlier of two limits (an open one, with no limit within 24 h, never wins)
    const earlier = (a, b) => !b || b.open || b.t == null ? a : !a || a.open || a.t == null ? b : b.t < a.t ? b : a;
    let duty = fdp, dutyBy = 'FDP';
    if (dp && earlier(fdp, dp) === dp && dp !== fdp) { duty = dp; dutyBy = 'DP'; }
    // the next check-in stays where it is now (for the last day this avoids the ±12 h clock rule wrapping)
    const sched = base.schedCi;
    // rest: on-block = next check-in - (check-out + minimum rest + CP)
    const rest = base.buffer != null ? search(r => r.complete && r.eciApplied != null && r.eciApplied <= sched, r => r.eciApplied != null ? sched - (r.eciApplied - r.on) : null) : null;
    let binding = duty, by = dutyBy;
    if (rest && earlier(duty, rest) === rest && rest !== duty) { binding = rest; by = 'Rest'; }
    return { duty, fdp, dp, dutyBy, rest, binding, by, current: base.on };
  }

  /* ---------- earliest check-in (the Excel Quick Check "solve for earliest check-in") ----------
     With the flights where they are, the earliest check-in for duty i that keeps
       duty: FDP within Max FDP (Max FDP is re-worked for every try, so WOCL is included) and, on a split, DP within Max DP
       rest (before): at or after the earliest legal check-in after the previous duty (min rest + CP)
       restAfter: the duty still leaves min rest + CP before the next check-in, which stays where it is (Excel Quick
         Check): an earlier check-in makes the duty longer, and a duty longer than the rest floor needs more rest
       binding: the latest of these
     Each is { t } or { none: true, t } when t is later than the latest possible check-in (leg 1 off-block - standard report). */
  function earliestCheckIns(days, i, est, opts) {
    const day = days[i];
    const base = computeDuty(day, est);
    if (!base || !base.complete) return null;
    const lt = base.legTimes, off0 = lt[0].off;
    const latest = off0 - depOffset(day.legs[0].type);          // check-in with the standard report
    const isoOf = a => new Date(Math.floor(a / DAY) * DAY * 60000).toISOString().slice(0, 10);
    // the duty with every flight fixed at its current time
    const pinned = Object.assign({}, day, {
      date: isoOf(off0), ci: '', ciExtra: '',
      ci2: base.split && base.split.ci2 != null && !base.split.locked ? fmtClock(base.split.ci2) : '',
      legs: day.legs.map((l, j) => Object.assign({}, l, { off: fmtClock(lt[j].off), on: fmtClock(lt[j].on), turn: '' }))
    });
    const evalAt = T => computeDuty(Object.assign({}, pinned, { _ciAbs: T }), est);
    // smallest T in [latest - 24 h, latest] that passes; limitOf gives the answer when even `latest` fails
    const search = (test, limitOf) => {
      let lo = latest - DAY, hi = latest;
      const rHi = evalAt(hi);
      if (!test(rHi)) { const t = limitOf(rHi); return { none: true, t: Number.isFinite(t) ? Math.ceil(t) : null }; }
      if (test(evalAt(lo))) return { t: lo, open: true };
      while (hi - lo > 1) {
        const mid = Math.floor((lo + hi) / 2);
        if (test(evalAt(mid))) hi = mid; else lo = mid;
      }
      return { t: hi };
    };
    const fdp = search(r => r.complete && r.fdp <= r.maxFdp, r => r.on - r.maxFdp - (r.splitValid ? r.gap : 0));
    const dp = base.splitValid ? search(r => r.complete && (r.dpMargin == null || r.dpMargin >= 0), r => r.co - r.maxDp) : null;
    const later = (a, b) => !b || b.open || b.t == null ? a : !a || a.open || a.t == null ? b : b.t > a.t ? b : a;
    let duty = fdp, dutyBy = 'FDP';
    if (dp && later(fdp, dp) === dp && dp !== fdp) { duty = dp; dutyBy = 'DP'; }
    let restAfter = null;
    {
      const withNext = computeChain(days.slice(i, i + 2), est)[0];
      if (withNext && withNext.complete && withNext.schedCi != null) {
        const sched = withNext.schedCi;
        const pass = r => r.complete && r.eciCp != null && r.eciCp <= sched;
        // when even the latest check-in is short: the check-in that would fit, if the rest depends on the duty length;
        // otherwise (the rest floor applies) no check-in helps
        restAfter = search(pass, r => {
          if (r.eciCp == null) return null;
          // the shortest rest this duty can ever need: the rest floor (+ extension add) + CP
          const floor = restFloor(r.hb, r.tzr, r.maxTz);
          if (typeof floor === 'string') return null;
          const minNeed = Math.min(floor + (r.ext ? r.extRestAdd : 0), tzrAtHome(r.hb, r.tzr) ? Infinity : REF.Rest_Cap);
          const cpF = r.posOnly ? 0 : cpr(minNeed, r.hb, r.tzr, '');
          const minCp = cpF - (r.coOps ? 0 : Math.min(cpF, r.lateCheckout || 0));   // a late C/O comes off the CP rest
          if (r.co + minNeed + minCp > sched) return null;   // short even with the shortest possible duty
          return r.ci + (r.eciCp - sched);                    // the rest shrinks 1:1 with the duty down to the floor
        });
        restAfter.sched = sched;
      }
    }
    let rest = null;
    if (i > 0) {
      const prev = computeChain(days.slice(i - 1, i + 1), est)[0];
      if (prev && prev.complete && prev.eciApplied != null) rest = { t: prev.eciApplied, none: prev.eciApplied > latest };
    }
    let binding = duty, by = dutyBy;
    if (rest && later(binding, rest) === rest && rest !== binding) { binding = rest; by = 'Rest'; }
    if (restAfter && later(binding, restAfter) === restAfter && restAfter !== binding) { binding = restAfter; by = 'Rest after'; }
    // nothing works when the rest after is short whatever the check-in
    if (restAfter && restAfter.none && restAfter.t == null) { binding = restAfter; by = 'Rest after'; }
    return { fdp, dp, duty, dutyBy, rest, restAfter, binding, by, latest, current: base.ci };
  }

  const fmtClock = abs => { const m = mod(Math.round(abs)); return String(Math.floor(m / H)).padStart(2, '0') + ':' + String(m % H).padStart(2, '0'); };

  function fmtDur(min) {
    const m = Math.abs(Math.round(min));
    return (min < 0 ? '-' : '') + Math.floor(m / H) + ':' + String(m % H).padStart(2, '0');
  }

  root.DutyRules = Object.freeze({
    REF, TZ_ZONES, DEP_TYPES, TZ_OPTIONS, DAY, isCEST, resolveZone,
    ESTIMATE, parseHM, dateToAbs, mod, fmtDur,
    airport, searchIcao, distanceNm, estimateBlock, tzDifference, tzOption,
    utcOffset, toLocal, clockDiff, woclOverlap, woclDed, sectorDed, maxFdp,
    tzrCheck, restFloor, restNeed, cpEligible, cpr, depOffset, status, LOCKED_TYPES, isLockedType, breakType, maxDp, earliestCheckIns,
    computeDuty, computeChain, latestOnBlocks
  });
})(typeof window !== 'undefined' ? window : globalThis);

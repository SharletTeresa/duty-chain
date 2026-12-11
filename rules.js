/**
 * @file rules.js
 * @description Duty and rest rules, ported from the Excel "Duty" sheet (Duty_Neu).
 *
 * - All times are whole minutes. Clock times are UTC, as typed on the Duty sheet.
 * - Absolute times are minutes since 1970-01-01 00:00 UTC, so a chain spanning
 *   several days keeps real dates instead of Excel's MOD(..., 1) clock math.
 * - REF mirrors the "Named Manager values" table on the Reference Tables sheet;
 *   changing a limit here updates every calculation.
 */
(function (root) {
  'use strict';

  const H = 60;
  const DAY = 24 * H;

  const REF = Object.freeze({
    WOCL_Start: 2 * H, // OMA 7.2 (15) p.7-4
    WOCL_End: 6 * H, // 06:00 exclusive
    WOCL_HomeBandHours: 1, // Requested interpretation: HB minus one hour through HB plus one hour, inclusive.
    WOCL_Cap: 2 * H, // OMA 7.4.3.3 p.7-6
    Day_MaxFDP: 13 * H, // OMA 7.4.3.1 p.7-6
    Night_Start: 22 * H, // OMA 7.4.5 (7) p.7-7
    Night_End: 5 * H,
    Night_MaxFDP: 11 * H + 45,
    Sector_StartNum: 3, // OMA 7.4.3.2 p.7-6
    Sector_PerDeduction: 30,
    Sector_Cap: 2 * H,
    Ext_FDP: 1 * H, // OMA 7.4.5 (1) p.7-7
    Ext_RestAdd: 2 * H, // OMA 7.4.5 (6) p.7-7: rest after an extended FDP with full CP rest before it
    Ext_RestAdd_NoCP: 4 * H, // Company policy: rest after an extended FDP without full CP rest before it
    // Extended FDP: max sectors by how far the FDP reaches into the WOCL (OMA 7.4.5)
    Ext_MaxSectors: 5, // No WOCL encroachment
    Ext_MaxSectors_WOCL: 4, // WOCL encroached by up to Ext_WOCL_Limit
    Ext_MaxSectors_WOCL2: 2, // WOCL encroached by more than Ext_WOCL_Limit
    Ext_WOCL_Limit: 2 * H,
    // Break / split: the break runs from check-out (on-block + 0:15) to the 2nd check-in
    // (off-block - 0:30, any leg type), so on-block to off-block = break + 0:45
    Break_MinGap: 2 * H, // OMA 7.4.4 (2) p.7-6 (on-block to off-block 2:45)
    Split_MinGap: 3 * H, // OMA 7.4.9.2 p.7-8 (on-block to off-block 3:45)
    Split_CheckOut: 15, // Check-out before the break
    Split_Report2: 30, // 2nd check-in before the first leg after the break (every leg type)
    Split_MaxLegsAfter: 2, // Max 2 legs after the break (Positioning not counted)
    MaxDP_Break: 14 * H, // OMA 7.4.4 (2) p.7-6
    MaxDP_Split: 18 * H, // OMA 7.4.9.2 p.7-8
    Rest_Home: 12 * H, // OMA 7.5.1.1 p.7-8
    Rest_Away: 10 * H, // OMA 7.5.1.2 p.7-8
    Rest_Cap: 18 * H,
    TZR_Threshold: 4, // OMA 7.5.1.3 p.7-8
    Rest_TZ4: 14 * H,
    TZR_MaxTZ: 12,
    CP_Rest: 2 * H, // Company policy
    Dep_Ferry: 30, // Company policy: check-in to departure
    Dep_PAX: 1 * H,
    Dep_Lineage: 1 * H + 30,
    Dep_Positioning: 1 * H, // No CP rest
    Watch_Threshold: 1 * H, // Status color threshold
    Default_TZ: 'AUTO', // CET in winter, CEST in summer (from each duty's date)
    CheckOut: 15, // On-block to end of duty
    TZR_HoursPerZone: 8,
    WOCL_StartFactor: 1,
    WOCL_CrossFactor: 0.5,
    ClockTime_InterpretationThreshold: 12 * H,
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
    { zone: 'NZDT', offset: 13, note: 'New Zealand summer' },
  ]);

  const DEP_TYPES = Object.freeze(['Ferry', 'PAX', 'Lineage', 'Positioning']);
  const TZ_OPTIONS = Object.freeze(['Less than 4', '4', '5', '6', '7', '8', '9', '10', '11', '12']);

  /**
   * Positive modulo (wraps a time into one day by default).
   * @param {number} a - The value.
   * @param {number} [n=DAY] - The modulus.
   * @returns {number} The wrapped value.
   */
  const mod = (a, n = DAY) => ((a % n) + n) % n;

  // ==================== Input parsing ====================

  /**
   * Parses a clock time ("0930", "9:30" or "09:30" -> 570).
   * @param {string} s - The time string.
   * @returns {number|null} Minutes after midnight, null if empty, or NaN if invalid.
   */
  function parseHM(s) {
    if (s == null) {
      return null;
    }
    const t = String(s).trim();
    if (!t) {
      return null;
    }
    const m = t.match(/^(\d{1,2}):?(\d{2})$/);
    if (!m) {
      return NaN;
    }
    const h = +m[1],
      mi = +m[2];
    if (h > 23 || mi > 59) {
      return NaN;
    }
    return h * H + mi;
  }

  /**
   * Converts an ISO date to minutes at 00:00 UTC that day (e.g. "2026-10-18").
   * @param {string} iso - The date (YYYY-MM-DD).
   * @returns {number|null} The absolute time in minutes, or null if invalid.
   */
  function dateToAbs(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
    if (!m) {
      return null;
    }
    return Date.UTC(+m[1], +m[2] - 1, +m[3]) / 60000;
  }

  /**
   * Finds the first absolute time at or after `after` whose clock time is `tod`.
   * @param {number} after - The absolute time to start from.
   * @param {number} tod - The clock time in minutes after midnight.
   * @returns {number} The absolute time in minutes.
   */
  function nextAt(after, tod) {
    let a = Math.floor(after / DAY) * DAY + tod;
    while (a < after) {
      a += DAY;
    }
    return a;
  }

  // ==================== VJ_ functions (ported from the Excel VBA module) ====================

  /**
   * Gets the last Sunday of a month (used for Central European summer time).
   * @param {number} year - The year.
   * @param {number} month - The month (1-12).
   * @returns {number} UTC midnight of that Sunday, in minutes.
   */
  function lastSunday(year, month) {
    const d = new Date(Date.UTC(year, month, 0));
    d.setUTCDate(d.getUTCDate() - d.getUTCDay());
    return d.getTime() / 60000;
  }

  /**
   * Checks if a moment falls in Central European summer time
   * (last Sunday of March 01:00 UTC to last Sunday of October 01:00 UTC).
   * @param {number} abs - The absolute time in minutes (UTC).
   * @returns {boolean} True if CEST applies.
   */
  function isCEST(abs) {
    const y = new Date(abs * 60000).getUTCFullYear();
    return abs >= lastSunday(y, 3) + H && abs < lastSunday(y, 10) + H;
  }

  /**
   * Resolves 'AUTO' to CET or CEST for a moment; any other zone is returned as is.
   * @param {string} zone - The zone name or AUTO.
   * @param {number} abs - The absolute time in minutes (UTC).
   * @returns {string} The resolved zone name.
   */
  const resolveZone = (zone, abs) =>
    !zone || zone === 'AUTO' ? (isCEST(abs) ? 'CEST' : 'CET') : zone;

  /**
   * Gets the UTC offset of a homebase zone. Port of VJ_UTCOffset.
   * @param {string} zone - The zone name.
   * @returns {number|null} The offset in hours, or null if unknown.
   */
  function utcOffset(zone) {
    const z = TZ_ZONES.find((t) => t.zone === (zone || REF.Default_TZ));
    return z ? z.offset : null;
  }

  /**
   * Converts a UTC clock time to local time. Port of VJ_ToLocal.
   * @param {number} utcTod - The UTC clock time in minutes.
   * @param {number} offsetHours - The UTC offset in hours.
   * @returns {number} The local clock time in minutes.
   */
  const toLocal = (utcTod, offsetHours) => mod(utcTod + offsetHours * H);

  /**
   * Calculates the signed difference of two clock times, read within ±12 h. Port of VJ_ClockDiff.
   * @param {number} later - The later clock time in minutes.
   * @param {number} earlier - The earlier clock time in minutes.
   * @returns {number} The difference in minutes.
   */
  function clockDiff(later, earlier) {
    const d = mod(later - earlier);
    return d > REF.ClockTime_InterpretationThreshold ? d - DAY : d;
  }

  /**
   * Calculates the WOCL overlap of a period in local clock times, including the next-day window. Port of VJ_WOCLOverlap.
   * @param {number} start - The local start time in minutes.
   * @param {number} end - The local end time in minutes.
   * @returns {number} The overlap in minutes.
   */
  function woclOverlap(start, end) {
    const e = end < start ? end + DAY : end;
    return (
      Math.max(0, Math.min(e, REF.WOCL_End) - Math.max(start, REF.WOCL_Start)) +
      Math.max(0, Math.min(e, REF.WOCL_End + DAY) - Math.max(start, REF.WOCL_Start + DAY))
    );
  }

  /**
   * Checks if a local time is inside the WOCL.
   * @param {number} s - The local clock time in minutes.
   * @returns {boolean} True if inside the WOCL.
   */
  const startsInWocl = (s) => s >= REF.WOCL_Start && s < REF.WOCL_End;

  /**
   * Calculates the WOCL deduction: 100% when the FDP starts in the WOCL, otherwise 50%, capped. Port of VJ_WOCLDed.
   * @param {number} start - The local start time in minutes.
   * @param {number} end - The local end time in minutes.
   * @returns {number} The deduction in minutes.
   */
  function woclDed(start, end) {
    const f = startsInWocl(start) ? REF.WOCL_StartFactor : REF.WOCL_CrossFactor;
    return Math.min(REF.WOCL_Cap, woclOverlap(start, end) * f);
  }

  /**
   * Calculates the sector deduction. Port of VJ_SectorDed.
   * @param {number} n - The number of sectors.
   * @returns {number} The deduction in minutes.
   */
  const sectorDed = (n) =>
    Math.min(REF.Sector_Cap, Math.max(0, n - (REF.Sector_StartNum - 1)) * REF.Sector_PerDeduction);

  /**
   * Checks if a local time is in the night window.
   * @param {number} s - The local clock time in minutes.
   * @returns {boolean} True if in the night window.
   */
  const inNight = (s) => s >= REF.Night_Start || s < REF.Night_End;

  /**
   * Calculates the Max FDP. Port of VJ_MaxFDP.
   * Rounded down to the whole minute, so a 50% WOCL deduction never gives a limit half a minute too generous.
   * @param {number} start - The local start time in minutes.
   * @param {number} end - The local end time in minutes.
   * @param {number} sectors - The number of sectors.
   * @param {boolean} ext - True for an extended FDP.
   * @param {number} [deduction] - WOCL minutes already weighted across active FDP segments.
   * @returns {number} The Max FDP in minutes.
   */
  function maxFdp(start, end, sectors, ext, deduction = woclDed(start, end)) {
    let m = REF.Day_MaxFDP - deduction - sectorDed(sectors) + (ext ? REF.Ext_FDP : 0);
    if (ext && inNight(start)) {
      m = Math.min(m, REF.Night_MaxFDP);
    }
    return Math.floor(m + 1e-9);
  }

  /**
   * Classifies a split duty break as a Split, a Break, or neither. Port of VJ_BreakType.
   * The break runs from check-out to the 2nd check-in (without the 0:15 and 0:30).
   * @param {number} gap - The break in minutes.
   * @returns {string|null} 'Split', 'Break' or null.
   */
  function breakType(gap) {
    if (gap >= REF.Split_MinGap) {
      return 'Split';
    }
    if (gap >= REF.Break_MinGap) {
      return 'Break';
    }
    return null;
  }

  /**
   * Gets the Max DP for a break type. Port of VJ_MaxDP.
   * @param {string|null} type - 'Split' or 'Break'.
   * @returns {number|null} The Max DP in minutes, or null.
   */
  const maxDp = (type) =>
    type === 'Split' ? REF.MaxDP_Split : type === 'Break' ? REF.MaxDP_Break : null;

  /**
   * Checks if time zone rest (TZR) applies. Port of VJ_TZRCheck.
   * @param {string} tz - The time zones crossed option.
   * @returns {string} The TZR status text.
   */
  function tzrCheck(tz) {
    if (tz == null || tz === '') {
      return '- - -';
    }
    if (tz === 'Less than 4') {
      return 'No';
    }
    const n = Number(tz);
    if (!Number.isFinite(n) || n < 0) {
      return 'CHECK TZ ENTRY';
    }
    return n >= REF.TZR_Threshold ? 'TZR - rest applied' : 'No';
  }

  /**
   * Checks if a TZR status means TZR applies.
   * @param {string} tzr - The TZR status text.
   * @returns {boolean} True if TZR applies.
   */
  const tzrApplies = (tzr) => String(tzr).slice(0, 3) === 'TZR';

  /**
   * Checks if TZR applies at homebase.
   * @param {boolean} hb - True for rest at homebase.
   * @param {string} tzr - The TZR status text.
   * @returns {boolean} True if TZR applies at homebase.
   */
  const tzrAtHome = (hb, tzr) => tzrApplies(tzr) && hb; // VJ_TZRAtHome

  /**
   * Gets the minimum rest floor. Port of VJ_RestFloor.
   * @param {boolean} hb - True for rest at homebase.
   * @param {string} tzr - The TZR status text.
   * @param {number|string} maxTz - The max time zones crossed.
   * @returns {number|string} The rest floor in minutes, or "Set Max TZ".
   */
  function restFloor(hb, tzr, maxTz) {
    if (tzrApplies(tzr) && hb) {
      const n = Number(maxTz);
      return maxTz !== '' && maxTz != null && Number.isFinite(n)
        ? n * REF.TZR_HoursPerZone * H
        : 'Set Max TZ';
    }
    if (tzrApplies(tzr)) {
      return REF.Rest_TZ4;
    }
    return hb ? REF.Rest_Home : REF.Rest_Away;
  }

  /**
   * Calculates the minimum rest after a duty. Port of VJ_RestNeed.
   * @param {number} duty - The duty length in minutes.
   * @param {boolean} hb - True for rest at homebase.
   * @param {boolean} ext - True for an extended FDP.
   * @param {string} tzr - The TZR status text.
   * @param {number|string} maxTz - The max time zones crossed.
   * @param {number} [extAdd] - Rest added after an extended FDP (2:00 after full CP rest, otherwise 4:00).
   * @returns {number|string} The rest in minutes, or "Set Max TZ".
   */
  function restNeed(duty, hb, ext, tzr, maxTz, extAdd) {
    const floor = restFloor(hb, tzr, maxTz);
    if (typeof floor === 'string') {
      return floor;
    }
    const rest = Math.max(duty, floor) + (ext ? (extAdd != null ? extAdd : REF.Ext_RestAdd) : 0);
    return tzrAtHome(hb, tzr) ? rest : Math.min(rest, REF.Rest_Cap);
  }

  /**
   * Gets the company policy rest a duty is eligible for. Port of VJ_CPEligible.
   * @param {boolean} hb - True for rest at homebase.
   * @param {string} tzr - The TZR status text.
   * @param {string} depType - The departure type.
   * @returns {number} The CP rest in minutes.
   */
  const cpEligible = (hb, tzr, depType) =>
    depType === 'Positioning' || tzrAtHome(hb, tzr) ? 0 : REF.CP_Rest;

  /**
   * Calculates the company policy rest added to the minimum rest (rest + CP never exceeds Rest_Cap). Port of VJ_CPR.
   * computeDuty skips it after a Positioning-only duty.
   * @param {number} rest - The minimum rest in minutes.
   * @param {boolean} hb - True for rest at homebase.
   * @param {string} tzr - The TZR status text.
   * @param {string} depType - The departure type.
   * @returns {number} The CP rest in minutes.
   */
  const cpr = (rest, hb, tzr, depType) =>
    Math.max(0, Math.min(cpEligible(hb, tzr, depType), REF.Rest_Cap - rest));

  /**
   * Gets the report time (check-in to departure) for a departure type. Port of VJ_DepOffset.
   * @param {string} type - The departure type.
   * @returns {number} The report time in minutes.
   */
  function depOffset(type) {
    switch (type) {
      case 'Ferry':
        return REF.Dep_Ferry;
      case 'Lineage':
        return REF.Dep_Lineage;
      case 'Positioning':
        return REF.Dep_Positioning;
      default:
        return REF.Dep_PAX;
    }
  }

  // Departure types whose check-in is fixed relative to leg 1's off-block
  const LOCKED_TYPES = Object.freeze(['Ferry', 'PAX', 'Positioning']);

  /**
   * Checks if a departure type's check-in is locked to leg 1.
   * @param {string} t - The departure type.
   * @returns {boolean} True if locked.
   */
  const isLockedType = (t) => LOCKED_TYPES.includes(t);

  /**
   * Gets the status of a duty. Port of VJ_Status.
   * @param {number} fdp - The FDP in minutes.
   * @param {number} max - The Max FDP in minutes.
   * @param {number|null} buffer - The rest buffer, or null when there is no next check-in.
   * @param {number|null} dpMargin - Max DP - duty (split duty only).
   * @param {boolean} sectorsOver - True if an extended FDP has more sectors than its WOCL band allows.
   * @returns {string} The status text.
   */
  function status(fdp, max, buffer, dpMargin, sectorsOver) {
    const dpOver = dpMargin != null && dpMargin < 0;
    const secOver = !!sectorsOver;
    const fdpOver = fdp > max || dpOver || secOver;
    const fdpWatch =
      max - fdp < REF.Watch_Threshold || (dpMargin != null && dpMargin < REF.Watch_Threshold);
    const has = buffer != null;
    const restShort = has && buffer < 0;
    const restWatch = has && buffer < REF.Watch_Threshold;
    const what =
      [fdp > max && 'FDP', dpOver && 'DP', secOver && 'SECTORS'].filter(Boolean).join(' & ') ||
      'FDP';
    if (fdpOver && restShort) {
      return what + ' & REST';
    }
    if (dpOver || secOver) {
      return 'EXCEEDS ' + what;
    }
    if (fdpOver) {
      return 'EXCEEDS LIMIT';
    }
    if (restShort) {
      return 'REST SHORT';
    }
    if (fdpWatch && restWatch) {
      return 'Observe Duty & Rest';
    }
    if (fdpWatch) {
      return 'Observe Duty';
    }
    if (restWatch) {
      return 'Observe Rest';
    }
    return 'OK';
  }

  // ==================== Airports, distances and leg estimates ====================

  // Leg time estimate settings (adjustable on the page)
  const ESTIMATE = Object.freeze({
    speedKt: 450, // Average block speed for the great-circle distance
    allowance: 20, // Taxi out/in + climb/descent, added to every leg
    turnaround: 90, // Standard turnaround between legs
    roundTo: 5, // Round estimates up to 5 minutes
  });

  let AIRPORTS = null;

  /**
   * Builds the airport index from AIRPORT_DATA (ICAO and IATA codes, built on first use).
   * @returns {Map<string, Object>} The airport index.
   */
  function airportIndex() {
    if (AIRPORTS) {
      return AIRPORTS;
    }
    AIRPORTS = new Map();
    const raw = root.AIRPORT_DATA || '';
    const iata = new Map();
    raw.split('\n').forEach((line) => {
      const p = line.split('|');
      if (p.length < 9) {
        return;
      }
      const a = {
        icao: p[0],
        iata: p[1],
        lat: +p[2],
        lon: +p[3],
        std: +p[4],
        hasStdOffset: p[4].trim() !== "" && Number.isFinite(+p[4]),
        tz: p[5],
        name: p[6],
        city: p[7],
        country: p[8],
      };
      AIRPORTS.set(a.icao, a);
      if (a.iata && !iata.has(a.iata)) {
        iata.set(a.iata, a);
      }
    });
    iata.forEach((a, code) => {
      if (!AIRPORTS.has(code)) {
        AIRPORTS.set(code, a);
      }
    });
    return AIRPORTS;
  }

  /**
   * Looks up an airport by ICAO (EDDB) or IATA (BER) code.
   * @param {string} code - The airport code.
   * @returns {Object|null} The airport, or null.
   */
  function airport(code) {
    const c = String(code || '')
      .trim()
      .toUpperCase();
    if (c.length < 3) {
      return null;
    }
    return airportIndex().get(c) || null;
  }

  // Sorted ICAO list (built on first use)
  let ICAO_LIST = null;

  /**
   * Finds airports whose ICAO code starts with a prefix (alphabetical), for suggestions while typing.
   * @param {string} prefix - The code prefix.
   * @param {number} [n] - The maximum number of results (default 8).
   * @returns {Object[]} The matching airports.
   */
  function searchIcao(prefix, n) {
    const q = String(prefix || '')
      .trim()
      .toUpperCase();
    if (!q) {
      return [];
    }
    if (!ICAO_LIST) {
      ICAO_LIST = [...new Set(airportIndex().values())]
        .filter((a) => /^[A-Z0-9]{4}$/.test(a.icao))
        .sort((a, b) => (a.icao < b.icao ? -1 : a.icao > b.icao ? 1 : 0));
    }
    let lo = 0,
      hi = ICAO_LIST.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (ICAO_LIST[mid].icao < q) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }
    const out = [];
    for (
      let k = lo;
      k < ICAO_LIST.length && out.length < (n || 8) && ICAO_LIST[k].icao.startsWith(q);
      k++
    ) {
      out.push(ICAO_LIST[k]);
    }
    return out;
  }

  /**
   * Calculates the great-circle distance between two airports.
   * @param {Object} a - The first airport.
   * @param {Object} b - The second airport.
   * @returns {number} The distance in nautical miles.
   */
  function distanceNm(a, b) {
    const rad = Math.PI / 180,
      Rnm = 3440.065;
    const dLat = (b.lat - a.lat) * rad,
      dLon = (b.lon - a.lon) * rad;
    const h =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
    return 2 * Rnm * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  /**
   * Estimates the block time of a leg from its distance.
   * @param {number} nm - The distance in nautical miles.
   * @param {Object} [est] - The estimate settings.
   * @returns {number} The block time in minutes (rounded up).
   */
  function estimateBlock(nm, est) {
    const e = est || ESTIMATE;
    const raw = (nm / Math.max(1, e.speedKt)) * H + e.allowance;
    return Math.ceil(raw / e.roundTo) * e.roundTo;
  }

  /**
   * Calculates the winter (standard time) difference between two airports, the short way round.
   * @param {Object} a - The first airport.
   * @param {Object} b - The second airport.
   * @returns {number} The difference in hours.
   */
  function tzDifference(a, b) {
    const d = Math.abs(a.std - b.std);
    return Math.min(d, 24 - d);
  }

  /**
   * Converts hours to the Duty sheet's "Time zones crossed" option.
   * @param {number} hours - The time difference in hours.
   * @returns {string} The option.
   */
  function tzOption(hours) {
    return hours < REF.TZR_Threshold
      ? 'Less than 4'
      : String(Math.min(REF.TZR_MaxTZ, Math.ceil(hours - 1e-9)));
  }

  // ==================== Single duty (one row of the Duty sheet) ====================

  /**
   * Computes one duty (one row of the Duty sheet).
   * Blank leg times and check-in are calculated:
   * check-in  = leg 1 off-block - departure offset (or typed)
   * leg 1 off = check-in + departure offset (if check-in typed)
   * leg n off = previous on-block + turnaround
   * on-block  = off-block + estimated block time from the airport codes
   * @param {Object} day - The day state.
   * @param {Object} [est] - The estimate settings.
   * @returns {Object} The duty result.
   */
  function computeDuty(day, est) {
    const e = Object.assign({}, ESTIMATE, est || {});
    const r = { errors: [], warnings: [], alerts: [], complete: false };
    r.dateAbs = dateToAbs(day.date);
    if (r.dateAbs == null) {
      r.errors.push('Set a date for this duty.');
      return r;
    }

    const legs = (day.legs || []).map((l) => {
      const from = airport(l.from),
        to = airport(l.to);
      const nm = from && to ? distanceNm(from, to) : null;
      return {
        type: l.type,
        fromCode: (l.from || '').trim().toUpperCase(),
        toCode: (l.to || '').trim().toUpperCase(),
        from,
        to,
        nm,
        est: nm != null ? estimateBlock(nm, e) : null,
        off: parseHM(l.off),
        on: parseHM(l.on),
        turn: parseHM(l.turn),
      };
    });
    legs.forEach((l, j) => {
      if (Number.isNaN(l.off)) {
        r.errors.push(`Leg ${j + 1}: off-block must be HH:MM.`);
      }
      if (Number.isNaN(l.on)) {
        r.errors.push(`Leg ${j + 1}: on-block must be HH:MM.`);
      }
      if (Number.isNaN(l.turn)) {
        r.errors.push(`Leg ${j + 1}: turnaround must be H:MM.`);
      }
      if (l.fromCode && !l.from) {
        r.warnings.push(`Leg ${j + 1}: airport ${l.fromCode} not found.`);
      }
      if (l.toCode && !l.to) {
        r.warnings.push(`Leg ${j + 1}: airport ${l.toCode} not found.`);
      }
      if (l.fromCode && l.fromCode === l.toCode) {
        r.warnings.push(
          `Leg ${j + 1} departs and arrives at ${l.fromCode}: check the airport codes.`
        );
      }
      if (j > 0 && legs[j - 1].toCode && l.fromCode && legs[j - 1].toCode !== l.fromCode) {
        r.warnings.push(
          `Leg ${j + 1} departs ${l.fromCode} but leg ${j} arrived at ${legs[j - 1].toCode}.`
        );
      }
    });
    r.firstType = legs.length ? legs[0].type : null;

    // Check-in. For Ferry, PAX and Positioning it is locked to leg 1:
    // check-in = leg 1 off-block - fixed report time.
    // A typed check-in on a locked type is a custom (e.g. longer) report; the departure stays put.
    r.ciLocked = legs.length > 0 && isLockedType(legs[0].type);
    const ciIn = parseHM(day.ci);
    if (Number.isNaN(ciIn)) {
      r.errors.push('Check-in must be HH:MM.');
    }
    r.ciAuto = false;
    r.ciCustom = false;
    r.ci = null;
    // Extra report (maintenance etc.): minutes added before the standard report time.
    // The check-in follows leg 1 when the departure moves.
    const extra = Number(day.ciExtra);
    r.ciExtra =
      Number.isFinite(extra) &&
      extra !== 0 &&
      String(day.ciExtra == null ? '' : day.ciExtra).trim() !== ''
        ? Math.round(extra)
        : 0;
    if (!(r.ciExtra && !Number.isFinite(ciIn) && legs.length && Number.isFinite(legs[0].off))) {
      r.ciExtra = 0;
    }
    if (Number.isFinite(day._ciAbs)) {
      r.ci = day._ciAbs; // Trial check-in (earliest check-in search); the legs carry their own times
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
        r.alerts.push(
          'Split duty needs at least two legs: add the leg after the break. Calculated as a standard duty.'
        );
      } else {
        const k = Math.max(
          0,
          Math.min(legs.length - 2, Number.isInteger(+day.breakAfter) ? +day.breakAfter : 0)
        );
        split = {
          k,
          mode: e.ci2Mode === 'typed' ? 'typed' : 'locked',
          ci2: null,
          ci2Auto: false,
          ci2Custom: false,
          locked: false,
        };
      }
    }
    const ci2In = parseHM(day.ci2);
    if (split && Number.isNaN(ci2In)) {
      r.errors.push('2nd check-in must be HH:MM.');
    }

    // Place each leg on the timeline after the previous one, filling in blanks
    let prevOn = null;
    r.legTimes = legs.map((l, j) => {
      const before = prevOn;
      let off = null,
        offAuto = false,
        on = null,
        onAuto = false;
      if (split && j === split.k + 1 && prevOn != null) {
        // First leg after the break: the 2nd check-in is 0:30 before it (every leg type)
        const rep = REF.Split_Report2;
        split.locked = split.mode === 'locked'; // 0:30 before the leg, for every leg type
        let ci2 = null;
        if (!split.locked && Number.isFinite(ci2In)) {
          ci2 = nextAt(prevOn - 3 * H, ci2In);
        }
        if (Number.isFinite(l.off)) {
          off = nextAt(ci2 != null ? ci2 : prevOn, l.off);
        } else if (Number.isFinite(l.turn)) {
          off = prevOn + l.turn;
          offAuto = true;
        } else if (ci2 != null) {
          off = ci2 + rep;
          offAuto = true;
        } else {
          off = prevOn + e.turnaround;
          offAuto = true;
        } // Standard turnaround (the page asks before stretching it to a Split)
        if (split.locked) {
          if (Number.isFinite(ci2In)) {
            ci2 = off - clockDiff(mod(off), ci2In);
            split.ci2Custom = true;
          } else {
            ci2 = off - rep;
          }
        } else if (ci2 == null) {
          ci2 = off - rep;
          split.ci2Auto = true;
        }
        split.ci2 = ci2;
      } else if (Number.isFinite(l.off)) {
        const after =
          j === 0 ? (r.ci != null && !r.ciAuto && !r.ciCustom ? r.ci : r.dateAbs) : prevOn;
        if (after != null) {
          off = nextAt(after, l.off);
        }
      } else if (j === 0 && r.ci != null) {
        off = r.ci + depOffset(l.type);
        offAuto = true;
      } else if (j > 0 && prevOn != null) {
        // Turnaround: typed for this leg, or the standard one
        off = prevOn + (Number.isFinite(l.turn) ? l.turn : e.turnaround);
        offAuto = true;
      }
      if (off != null) {
        if (Number.isFinite(l.on)) {
          on = nextAt(off, l.on);
        } else if (l.est != null) {
          on = off + l.est;
          onAuto = true;
        }
      }
      prevOn = on;
      const ground = j > 0 && off != null && before != null ? off - before : null;
      return {
        off,
        on,
        offAuto,
        onAuto,
        block: off != null && on != null ? on - off : null,
        nm: l.nm,
        est: l.est,
        ground,
        from: l.from,
        to: l.to,
      };
    });

    const placed = r.legTimes.filter((t) => t.off != null && t.on != null);
    // Sectors = legs flown (Positioning legs not counted)
    r.posLegs = legs.filter(
      (l, j) => l.type === 'Positioning' && r.legTimes[j].off != null && r.legTimes[j].on != null
    ).length;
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
        if (n !== r.sectorsAuto) {
          r.warnings.push(
            `Sectors set to ${n} (${r.sectorsAuto} counted from the legs): the sector deduction uses ${n}. Clear Sectors to count the legs again.`
          );
        }
      } else {
        r.errors.push('Sectors must be a whole number.');
      }
    }

    // Time zones crossed: typed, or the winter time difference between the
    // first departure and the last arrival airport
    r.tzAuto = !day.tz;
    const firstApt = legs.length ? legs[0].from : null;
    const lastApt = legs.length ? legs[legs.length - 1].to : null;
    if (firstApt && lastApt) {
      r.tzDiff = tzDifference(firstApt, lastApt);
      r.tzPair = firstApt.icao + ' → ' + lastApt.icao;
    }
    if (day.tz) {
      r.tzCrossed = day.tz;
    } else if (r.tzDiff != null) {
      r.tzCrossed = tzOption(r.tzDiff);
    } else {
      r.tzCrossed = 'Less than 4';
      if (legs.length) {
        r.warnings.push(
          'Time zones crossed assumed less than 4: enter both airport codes to check it.'
        );
      }
    }
    r.tzr = tzrCheck(r.tzCrossed);
    r.woclTzAuto = !day.woclTz || day.woclTz === 'AUTO';
    r.woclTz = resolveZone(day.woclTz || REF.Default_TZ, r.ci != null ? r.ci : r.dateAbs + 12 * H);
    // The single checkbox confirms 48 h since leaving the home-base time zone.
    // Keep that answer separate from the clock selected for WOCL.
    r.woclAcclimatized = !!day.woclAcclimatized;
    r.woclLocal = false;
    r.hb = !!day.hb;
    r.ext = (day.dutyType || (day.ext ? 'ext' : 'std')) === 'ext';
    r.maxTz = day.maxTz === '' || day.maxTz == null ? '' : Number(day.maxTz);

    if (r.ci == null || !placed.length || r.errors.length) {
      return r;
    }
    const missing = r.legTimes.findIndex((t) => t.off == null || t.on == null);
    if (missing >= 0) {
      r.warnings.push(
        `Leg ${missing + 1} needs times: enter both airport codes or the off- and on-block.`
      );
      return r;
    }

    if (!r.ciAuto && !r.legTimes[0].offAuto) {
      const report = r.legTimes[0].off - r.ci;
      if (report < 0) {
        r.warnings.push('Check-in is after leg 1 off-block.');
      } else if (report < depOffset(legs[0].type)) {
        r.warnings.push(
          `Report time ${fmtDur(report)} is shorter than the ${fmtDur(depOffset(legs[0].type))} for ${legs[0].type}.`
        );
      }
    }
    r.report = r.legTimes[0].off - r.ci;
    if (placed.some((p) => p.block > 12 * H)) {
      r.warnings.push('A leg is over 12 hours block. Check the times.');
    }
    // A time earlier than the previous one is read as the next day; warn when the gap is long
    r.legTimes.forEach((t, j) => {
      if (j > 0 && t.ground != null && t.ground > 12 * H) {
        r.warnings.push(
          `Leg ${j + 1} departs ${fmtDur(t.ground)} after leg ${j} lands, so its off-block is read as the next day. Check the time.`
        );
      }
    });

    r.on = placed[placed.length - 1].on;
    r.utcOffset = utcOffset(r.woclTz);
    if (!Number.isFinite(r.utcOffset)) {
      r.errors.push('WOCL requires a valid home-base time zone.');
      return r;
    }
    if (r.woclAcclimatized) {
      if (!firstApt) {
        r.errors.push('Cannot determine the WOCL band without a known departure airport.');
        return r;
      }
      // Compare both offsets at first check-in, including daylight saving.
      const when = new Date(r.ci * 60000);
      let localOff = null;
      if (firstApt.tz) {
        try {
          const parts = new Intl.DateTimeFormat('en-CA', {
            timeZone: firstApt.tz,
            hourCycle: 'h23',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
          }).formatToParts(when);
          const q = {};
          parts.forEach((x) => {
            q[x.type] = x.value;
          });
          localOff =
            (Date.UTC(+q.year, +q.month - 1, +q.day, +q.hour % 24, +q.minute) - when.getTime()) /
            3600000;
        } catch (e) {
          localOff = null;
        }
      }
      if (localOff == null && firstApt.hasStdOffset) {
        localOff = firstApt.std;
        r.warnings.push('WOCL uses the departure airport standard offset. Verify daylight saving.');
      }
      if (!Number.isFinite(localOff)) {
        r.errors.push('Cannot determine the departure airport time zone for WOCL.');
        return r;
      }
      if (Math.abs(localOff - r.utcOffset) > REF.WOCL_HomeBandHours) {
        r.woclLocal = true;
        r.utcOffset = localOff;
        r.woclTz = firstApt.tz || 'LOCAL UTC' + (localOff >= 0 ? '+' : '') + localOff;
        r.woclTzAuto = false;
      }
    }
    r.localStart = toLocal(mod(r.ci), r.utcOffset);
    r.localEnd = toLocal(mod(r.on), r.utcOffset);
    // Check-out is 0:15 after the last on-block. Only a duty made up entirely of Positioning legs
    // has no check-out; once a PAX, Ferry or Lineage leg is flown, the check-out applies.
    r.lastType = legs[legs.length - 1].type;
    r.posOnly = legs.every((l) => l.type === 'Positioning');
    r.checkOutNormal = r.posOnly ? 0 : REF.CheckOut;
    r.checkOut = r.checkOutNormal;
    r.coNormal = r.on + r.checkOutNormal;
    const coIn = parseHM(day.checkout);
    if (Number.isNaN(coIn)) {
      r.errors.push('Check-out must be HH:MM.');
    }
    r.coMandatory = !!day.checkoutMandatory;
    r.coCustom = false;
    r.co = r.coNormal;
    if (Number.isFinite(coIn)) {
      const typed = nextAt(r.on, coIn);
      if (typed >= r.coNormal) {
        r.co = typed;
        r.coCustom = typed !== r.coNormal;
      } else {
        r.warnings.push('Check-out cannot be earlier than the normal check-out.');
      }
    }
    r.lateCheckout = Math.max(0, r.co - r.coNormal);
    // Late check-out for a mandatory operational need: full CP rest from the late check-out.
    // Any other late check-out comes off the CP rest (see the rest block below).
    r.coOps = r.coMandatory && r.lateCheckout > 0;
    r.duty = r.co - r.ci;
    r.fdp = r.on - r.ci;

    // Split duty: FDP = both parts without the break; duty (whole span) is checked against Max DP
    r.split = split;
    r.splitValid = false;
    if (split) {
      const t2 = r.legTimes[split.k + 1];
      split.ob1 = r.legTimes[split.k].on;
      split.co1 = split.ob1 + REF.Split_CheckOut; // Check-out before the break
      split.gap = split.ci2 - split.co1; // Break: check-out to 2nd check-in
      split.ground = t2.off - split.ob1; // On-block to off-block (break + 0:45 with the standard times)
      split.counted = split.ground;
      split.type = breakType(split.gap);
      split.report = t2.off - split.ci2;
      const rep = REF.Split_Report2;
      if (split.report < 0) {
        r.warnings.push(`2nd check-in is after leg ${split.k + 2} off-block.`);
      } else if (!split.ci2Auto && split.report < rep) {
        r.warnings.push(
          `2nd report time ${fmtDur(split.report)} is shorter than the ${fmtDur(rep)} after a break.`
        );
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
        r.alerts.push(
          `The break of ${fmtDur(split.gap)} (check-out ${fmtClock(split.co1)} to 2nd check-in ${fmtClock(split.ci2)}) is too short for a split duty: ` +
            `it needs ${fmtDur(REF.Break_MinGap)} for a Break or ${fmtDur(REF.Split_MinGap)} for a Split (on-block to off-block ${fmtDur(REF.Break_MinGap + REF.Split_CheckOut + REF.Split_Report2)} / ${fmtDur(REF.Split_MinGap + REF.Split_CheckOut + REF.Split_Report2)}). Calculated as a standard duty.`
        );
      }
    }
    r.dutyType = r.splitValid ? 'split' : r.dutyTypeAsked === 'ext' ? 'ext' : 'std';
    // Split duty: max 2 legs after the break (Positioning not counted)
    r.legsAfterBreak = null;
    r.splitLegsOver = false;
    if (r.splitValid) {
      r.legsAfterBreak = legs.filter((l, j) => j > split.k && l.type !== 'Positioning').length;
      r.splitLegsOver = r.legsAfterBreak > REF.Split_MaxLegsAfter;
    }
    // Proposed interpretation of OM-A 7.4.2 Note 2 and 7.4.3.3, pending
    // operator confirmation. Only a full Split interrupts WOCL exposure.
    // Assess each FDP start independently and retain one daily deduction cap.
    const fullSplit = r.splitValid && split.type === 'Split';
    const firstEnd = fullSplit ? toLocal(mod(split.ob1), r.utcOffset) : r.localEnd;
    r.woclOverlap = woclOverlap(r.localStart, firstEnd);
    r.woclDed = woclDed(r.localStart, firstEnd);
    let startsInside = startsInWocl(r.localStart);
    if (fullSplit) {
      const secondStart = toLocal(mod(split.ci2), r.utcOffset);
      r.woclOverlap += woclOverlap(secondStart, r.localEnd);
      r.woclDed = Math.min(REF.WOCL_Cap, r.woclDed + woclDed(secondStart, r.localEnd));
      startsInside = startsInside || startsInWocl(secondStart);
    }
    r.woclFlag = r.woclOverlap <= 0 ? 'No' : startsInside ? 'YES starts' : 'YES crosses';

    r.baseMax = REF.Day_MaxFDP;
    r.sectorDed = sectorDed(r.sectors);
    r.maxFdp = maxFdp(r.localStart, r.localEnd, r.sectors, r.ext, r.woclDed);
    r.margin = r.maxFdp - r.fdp;
    // Extended FDP: sector limit by WOCL encroachment (none: 5, up to 2:00: 4, over 2:00: 2)
    r.sectorLimit = null;
    r.sectorsOver = false;
    if (r.ext) {
      r.sectorLimit =
        r.woclOverlap > REF.Ext_WOCL_Limit
          ? REF.Ext_MaxSectors_WOCL2
          : r.woclOverlap > 0
            ? REF.Ext_MaxSectors_WOCL
            : REF.Ext_MaxSectors;
      r.sectorsOver = r.sectors > r.sectorLimit;
    }
    r.marginNoExt = Math.floor(r.baseMax - r.woclDed - r.sectorDed + 1e-9) - r.fdp;

    // Rest added after an extension: typed (+2:00 / +4:00), or derived from the rest before this duty in computeChain
    const xr = String(day.extRest == null ? '' : day.extRest).trim();
    r.extRestAuto = xr !== '2' && xr !== '4';
    r.extRestAdd =
      xr === '2'
        ? REF.Ext_RestAdd
        : xr === '4'
          ? REF.Ext_RestAdd_NoCP
          : Number.isFinite(day._extRestAuto)
            ? day._extRestAuto
            : REF.Ext_RestAdd_NoCP;
    r.extRestWhy =
      day._extRestWhy || (r.extRestAuto ? 'no rest before this duty in the chain' : 'set by hand');
    const need = restNeed(r.duty, r.hb, r.ext, r.tzr, r.maxTz, r.extRestAdd);
    if (typeof need === 'string') {
      r.restError = need;
      r.warnings.push('TZR applies at homebase: enter Max TZ crossed to get the rest.');
    } else {
      r.restNeed = need;
      r.eciMin = r.co + need; // Column Y: Earliest CI (min rest)
      // Company policy rest: 2:00, rest + CP never over 18:00, none after a Positioning-only duty
      // (depends on today's duty, not on the next day's departure type).
      // CP rest buffers a late check-out, so a late C/O is taken off it:
      //   Rest given = legal rest (duty incl. late C/O) + CP rest - late C/O
      // Up to 2:00 late, the earliest check-in stays where the normal check-out would have put it.
      // The legal minimum rest always runs from the actual check-out, so it is never cut.
      // Late C/O for a mandatory operational need: full CP rest, counted from the late check-out.
      r.cpFull = r.posOnly ? 0 : cpr(need, r.hb, r.tzr, '');
      r.cpBase = r.cpFull; // Same value under its earlier name
      r.cpCut = r.coOps ? 0 : Math.min(r.cpFull, r.lateCheckout);
      r.cp = r.cpFull - r.cpCut;
      r.eciCp = r.eciMin + r.cp; // Column Z: Earliest CI w/ CP
    }
    r.complete = true;
    return r;
  }

  // ==================== Chain: links each duty's rest to the next check-in ====================

  /**
   * Checks if the rest before duty i was at least minimum rest + CP.
   * @param {Object[]} out - The duty results.
   * @param {number} i - The day index.
   * @returns {boolean|null} True if full, or null when there is no duty before it.
   */
  const fullCpBefore = (out, i) => {
    const p = i > 0 ? out[i - 1] : null;
    return p && p.complete && p.buffer != null ? p.buffer >= 0 : null;
  };

  /**
   * Computes a chain of duties, linking each duty's rest to the next check-in.
   * @param {Object[]} days - The day states.
   * @param {Object} [est] - The estimate settings.
   * @returns {Object[]} The duty results.
   */
  function computeChain(days, est) {
    const out = days.map((d) => computeDuty(d, est));
    out.forEach((r0, i) => {
      // Extension rest: +2:00 after full CP rest before the duty, otherwise +4:00
      if (r0.complete && r0.ext && r0.extRestAuto) {
        const full = fullCpBefore(out, i);
        if (full !== null) {
          out[i] = computeDuty(
            Object.assign({}, days[i], {
              _extRestAuto: full ? REF.Ext_RestAdd : REF.Ext_RestAdd_NoCP,
              _extRestWhy: full
                ? 'full CP rest before this duty'
                : 'no full CP rest before this duty',
            }),
            est
          );
        }
      }
      const r = out[i];
      const next = out[i + 1];
      r.depType = next ? next.firstType || 'PAX' : days[i].nextType || 'PAX'; // Column AA
      r.depFromNext = !!next;
      if (r.complete && r.eciMin != null) {
        r.eciApplied = r.eciCp; // Column AB
        r.earliestDep = r.eciApplied + depOffset(r.depType); // Column AC
        if (next && next.ci != null) {
          r.schedCi = next.ci; // Column AD
        } else if (!next) {
          const tod = parseHM(days[i].nextCi);
          if (Number.isFinite(tod)) {
            r.schedCi = r.eciApplied + clockDiff(tod, mod(r.eciApplied));
          }
        }
        if (r.schedCi != null) {
          r.buffer = r.schedCi - r.eciApplied; // Column AE
          r.restAvailable = r.schedCi - r.co;
        }
      }
      if (r.complete) {
        r.status = status(
          r.fdp,
          r.maxFdp,
          r.buffer == null ? null : r.buffer,
          r.splitValid ? r.dpMargin : null,
          r.sectorsOver || r.splitLegsOver
        );
      }
    });
    return out;
  }

  // ==================== Latest on-block (Excel "solve for latest on-block") ====================

  /**
   * Finds the latest on-block of the last leg of duty i (Excel "solve for latest on-block").
   * - duty: FDP within Max FDP (recomputed on every try, so WOCL is included)
   * - rest: next check-in at or after the earliest legal check-in (min rest + CP)
   * - binding: whichever comes first
   * Each is { t } (absolute minutes); { none: true, t } when even the earliest on-block fails
   * (t is the on-block the limit would need, before the last off-block, so not reachable);
   * or { t, open: true } when there is no limit within 24 h. rest is null without a next check-in.
   * @param {Object[]} days - The day states.
   * @param {number} i - The day index.
   * @param {Object} [est] - The estimate settings.
   * @returns {Object|null} The latest on-block limits, or null if the duty is incomplete.
   */
  function latestOnBlocks(days, i, est) {
    // Day i only depends on itself and the next check-in, so only those two are computed
    const pair = days.slice(i, i + 2);
    if (i > 0) {
      const self = computeChain(days.slice(i - 1, i + 1), est)[1];
      if (self && self.ext && self.extRestAuto) {
        pair[0] = Object.assign({}, pair[0], {
          _extRestAuto: self.extRestAdd,
          _extRestWhy: self.extRestWhy,
        });
      }
    }
    const base = computeChain(pair, est)[0];
    if (!base || !base.complete) {
      return null;
    }
    const lastJ = days[i].legs.length - 1;
    const off = base.legTimes[lastJ].off;
    // Format a time as HH:MM
    const hmS = (t) => {
      const m = mod(Math.round(t));
      return String(Math.floor(m / H)).padStart(2, '0') + ':' + String(m % H).padStart(2, '0');
    };
    const d0 = pair[0];
    // Compute the duty with the last on-block at time T
    const evalAt = (T) => {
      const legs = d0.legs.slice();
      legs[lastJ] = Object.assign({}, legs[lastJ], { on: hmS(T) });
      return computeChain([Object.assign({}, d0, { legs })].concat(pair.slice(1)), est)[0];
    };
    // limitOf(r) = the on-block at which that limit is reached (used when no on-block works)
    // Binary search for the latest on-block that passes the test
    const search = (test, limitOf) => {
      let lo = off + 1,
        hi = off + DAY - 1;
      if (!test(evalAt(lo))) {
        const r0 = evalAt(lo);
        const t = r0.complete && limitOf ? limitOf(r0) : null;
        return { none: true, t: Number.isFinite(t) ? Math.floor(t) : null };
      }
      if (test(evalAt(hi))) {
        return { t: hi, open: true };
      }
      while (hi - lo > 1) {
        const mid = Math.floor((lo + hi) / 2);
        if (test(evalAt(mid))) {
          lo = mid;
        } else {
          hi = mid;
        }
      }
      return { t: lo };
    };
    const fdp = search(
      (r) => r.complete && r.fdp <= r.maxFdp,
      (r) => r.ci + r.maxFdp + (r.splitValid ? r.gap : 0)
    );
    // Split duty: the duty period must also stay within Max DP
    const dp = base.splitValid
      ? search(
          (r) => r.complete && (r.dpMargin == null || r.dpMargin >= 0),
          (r) => r.ci + r.maxDp - r.checkOut
        )
      : null;
    // Pick the earlier of two limits (an open limit never wins)
    const earlier = (a, b) =>
      !b || b.open || b.t == null ? a : !a || a.open || a.t == null ? b : b.t < a.t ? b : a;
    let duty = fdp,
      dutyBy = 'FDP';
    if (dp && earlier(fdp, dp) === dp && dp !== fdp) {
      duty = dp;
      dutyBy = 'DP';
    }
    // Keep the next check-in where it is (avoids the ±12 h clock rule wrapping on the last day)
    const sched = base.schedCi;
    // Rest: on-block = next check-in - (check-out + minimum rest + CP)
    const rest =
      base.buffer != null
        ? search(
            (r) => r.complete && r.eciApplied != null && r.eciApplied <= sched,
            (r) => (r.eciApplied != null ? sched - (r.eciApplied - r.on) : null)
          )
        : null;
    let binding = duty,
      by = dutyBy;
    if (rest && earlier(duty, rest) === rest && rest !== duty) {
      binding = rest;
      by = 'Rest';
    }
    return { duty, fdp, dp, dutyBy, rest, binding, by, current: base.on };
  }

  // ==================== Earliest check-in (Excel Quick Check "solve for earliest check-in") ====================
  /**
   * Finds the earliest check-in for duty i with the flights where they are (Excel Quick Check).
   * - duty: FDP within Max FDP and, on a split, DP within Max DP
   * - rest (before): at or after the earliest legal check-in after the previous duty
   * - restAfter: still leaves min rest + CP before the next check-in
   * - binding: the latest of these
   * Each is { t }, or { none: true, t } when t is later than the latest possible check-in
   * (leg 1 off-block - standard report).
   * @param {Object[]} days - The day states.
   * @param {number} i - The day index.
   * @param {Object} [est] - The estimate settings.
   * @param {Object} [opts] - Unused.
   * @returns {Object|null} The earliest check-in limits, or null if the duty is incomplete.
   */
  function earliestCheckIns(days, i, est, opts) {
    const day = days[i];
    const base = computeDuty(day, est);
    if (!base || !base.complete) {
      return null;
    }
    const lt = base.legTimes,
      off0 = lt[0].off;
    const latest = off0 - depOffset(day.legs[0].type); // Check-in with the standard report
    // Convert an absolute time to an ISO date
    const isoOf = (a) => new Date(Math.floor(a / DAY) * DAY * 60000).toISOString().slice(0, 10);
    // The duty with every flight fixed at its current time
    const pinned = Object.assign({}, day, {
      date: isoOf(off0),
      ci: '',
      ciExtra: '',
      ci2:
        base.split && base.split.ci2 != null && !base.split.locked ? fmtClock(base.split.ci2) : '',
      legs: day.legs.map((l, j) =>
        Object.assign({}, l, { off: fmtClock(lt[j].off), on: fmtClock(lt[j].on), turn: '' })
      ),
    });
    // Compute the duty with a trial check-in at time T
    const evalAt = (T) => computeDuty(Object.assign({}, pinned, { _ciAbs: T }), est);
    // Binary search for the smallest T in [latest - 24 h, latest] that passes
    const search = (test, limitOf) => {
      let lo = latest - DAY,
        hi = latest;
      const rHi = evalAt(hi);
      if (!test(rHi)) {
        const t = limitOf(rHi);
        return { none: true, t: Number.isFinite(t) ? Math.ceil(t) : null };
      }
      if (test(evalAt(lo))) {
        return { t: lo, open: true };
      }
      while (hi - lo > 1) {
        const mid = Math.floor((lo + hi) / 2);
        if (test(evalAt(mid))) {
          hi = mid;
        } else {
          lo = mid;
        }
      }
      return { t: hi };
    };
    const fdp = search(
      (r) => r.complete && r.fdp <= r.maxFdp,
      (r) => r.on - r.maxFdp - (r.splitValid ? r.gap : 0)
    );
    const dp = base.splitValid
      ? search(
          (r) => r.complete && (r.dpMargin == null || r.dpMargin >= 0),
          (r) => r.co - r.maxDp
        )
      : null;
    // Pick the later of two limits (an open limit never wins)
    const later = (a, b) =>
      !b || b.open || b.t == null ? a : !a || a.open || a.t == null ? b : b.t > a.t ? b : a;
    let duty = fdp,
      dutyBy = 'FDP';
    if (dp && later(fdp, dp) === dp && dp !== fdp) {
      duty = dp;
      dutyBy = 'DP';
    }
    let restAfter = null;
    {
      const withNext = computeChain(days.slice(i, i + 2), est)[0];
      if (withNext && withNext.complete && withNext.schedCi != null) {
        const sched = withNext.schedCi;
        // Check if the rest after still fits before the next check-in
        const pass = (r) => r.complete && r.eciCp != null && r.eciCp <= sched;
        // When even the latest check-in is short: return the check-in that would fit if the rest
        // depends on the duty length; otherwise (rest floor applies) no check-in helps
        restAfter = search(pass, (r) => {
          if (r.eciCp == null) {
            return null;
          }
          // Shortest rest this duty can ever need: rest floor (+ extension add) + CP
          const floor = restFloor(r.hb, r.tzr, r.maxTz);
          if (typeof floor === 'string') {
            return null;
          }
          const minNeed = Math.min(
            floor + (r.ext ? r.extRestAdd : 0),
            tzrAtHome(r.hb, r.tzr) ? Infinity : REF.Rest_Cap
          );
          const cpF = r.posOnly ? 0 : cpr(minNeed, r.hb, r.tzr, '');
          const minCp = cpF - (r.coOps ? 0 : Math.min(cpF, r.lateCheckout || 0)); // A late C/O comes off the CP rest
          if (r.co + minNeed + minCp > sched) {
            return null;
          } // Short even with the shortest possible duty
          return r.ci + (r.eciCp - sched); // Rest shrinks 1:1 with the duty down to the floor
        });
        restAfter.sched = sched;
      }
    }
    let rest = null;
    if (i > 0) {
      const prev = computeChain(days.slice(i - 1, i + 1), est)[0];
      if (prev && prev.complete && prev.eciApplied != null) {
        rest = { t: prev.eciApplied, none: prev.eciApplied > latest };
      }
    }
    let binding = duty,
      by = dutyBy;
    if (rest && later(binding, rest) === rest && rest !== binding) {
      binding = rest;
      by = 'Rest';
    }
    if (restAfter && later(binding, restAfter) === restAfter && restAfter !== binding) {
      binding = restAfter;
      by = 'Rest after';
    }
    // Nothing works when the rest after is short at any check-in
    if (restAfter && restAfter.none && restAfter.t == null) {
      binding = restAfter;
      by = 'Rest after';
    }
    return { fdp, dp, duty, dutyBy, rest, restAfter, binding, by, latest, current: base.ci };
  }

  /**
   * Formats an absolute time as HH:MM.
   * @param {number} abs - The absolute time in minutes.
   * @returns {string} The formatted time.
   */
  const fmtClock = (abs) => {
    const m = mod(Math.round(abs));
    return String(Math.floor(m / H)).padStart(2, '0') + ':' + String(m % H).padStart(2, '0');
  };

  /**
   * Formats a duration as H:MM (with a minus sign if negative).
   * @param {number} min - The duration in minutes.
   * @returns {string} The formatted duration.
   */
  function fmtDur(min) {
    const m = Math.abs(Math.round(min));
    return (min < 0 ? '-' : '') + Math.floor(m / H) + ':' + String(m % H).padStart(2, '0');
  }

  root.DutyRules = Object.freeze({
    REF,
    TZ_ZONES,
    DEP_TYPES,
    TZ_OPTIONS,
    DAY,
    isCEST,
    resolveZone,
    ESTIMATE,
    parseHM,
    dateToAbs,
    mod,
    fmtDur,
    airport,
    searchIcao,
    distanceNm,
    estimateBlock,
    tzDifference,
    tzOption,
    utcOffset,
    toLocal,
    clockDiff,
    woclOverlap,
    woclDed,
    sectorDed,
    maxFdp,
    tzrCheck,
    restFloor,
    restNeed,
    cpEligible,
    cpr,
    depOffset,
    status,
    LOCKED_TYPES,
    isLockedType,
    breakType,
    maxDp,
    earliestCheckIns,
    computeDuty,
    computeChain,
    latestOnBlocks,
  });
})(typeof window !== 'undefined' ? window : globalThis);

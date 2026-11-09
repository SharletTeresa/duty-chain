# Duty Chain

Browser-only duty and rest checker for a multi-day duty chain, ported from the Excel
"Duty" sheet (Duty_Neu). No build step and no dependencies: open `index.html` to run it
locally, or use the VS Code "Live Server" extension.

## Files

| File | What it does |
|---|---|
| `index.html` | Page skeleton |
| `styles.css` | Layout and light/dark themes |
| `airports.js` | ~17,000 airports (ICAO/IATA, position, time zone), from github.com/mwgg/Airports (MIT) |
| `rules.js` | All duty/rest rules and limits (`REF` = Reference Tables). No UI code. |
| `app.js` | Chain state, chain table, timeline, day reports, violations panel, screenshot reader |
| `worker.js` | Cloudflare backend: serves the site and `/api/read-schedule` (Workers AI) |
| `wrangler.jsonc` | Cloudflare settings: Worker name, website files, AI binding |
| `.assetsignore` | Files not published with the website |

## What the page does

- **Tabs**: each chain has its own tab. "New chain" opens a new tab (the old one is kept), copies the
  chain to a new tab, or clears it.
- **Chain table**: one row per duty, legs underneath. Every input can be edited here.
- **Chain timeline**: every duty on one time line, with WOCL, Max FDP, rest and latest on-block.
  Drag to change times; click a flight for its type and options, double-click for its day report.
  Rest the mouse on a day tab for a quick summary (FDP, DP and rest meters, Latest OB); click the tab for the full report.
  "+" at the end of a lane adds a blank leg, or legs read from a screenshot or text.
- **Day reports**: all inputs per duty, with FDP and Rest meters.
- **Moving duties**: "Move ▾" on a day report (or right-click a day tab) swaps a duty with the day before or
  after, or puts a new blank day in its place and moves it one day later. Dates stay with the day numbers.
- **Violations** (right side): every limit broken in the chain, plus a Watch list. Click to open the day.
- **Screenshots**: Ctrl+V works anywhere on the page: into a flight with its dropdown open, after the
  last leg with the "+" menu open, otherwise into the day you are in. "Read schedule" at the top also
  takes files and text. Times are read as UTC. If the AI pairs the times so that legs overlap, the page puts the
  airport/time labels in time order and pairs them again, and says so.

Each "Day" is one duty, not one calendar day: two duties can share a date when a full rest fits between them.
"+ Add day" starts the new duty at the earliest legal check-in, and a schedule read from a screenshot or text is
split into separate duties wherever a ground time is long enough for rest (10:45 or more).

Typed times are always UTC; the UTC / Local switch only changes what is shown. A time earlier than the
one before it is read as the next day (flagged when a turnaround comes out over 12 hours).

## Rules that differ from the Excel

- No company-policy rest after a Positioning-only duty (the Excel skipped it before a Positioning departure).
- No check-out after a Positioning last leg.
- Check-in is locked to leg 1 for Ferry, PAX and Positioning; a longer report is kept as an extra report
  that moves with the departure.
- Sectors do not count Positioning legs.
- Extended FDP leg limit: 5 sectors, 4 with up to 2:00 WOCL overlap, 2 with more.
- Split duty: the break runs from check-out (on-block + 0:15) to the 2nd check-in (off-block − 0:30, every
  leg type) and must be 2:00 for a Break or 3:00 for a Split; at most 2 legs after it (Positioning not counted).
  If the break is too short, the page asks whether to move the next leg; nothing moves on its own.
- Rest after an extension: +2:00 when the crew had full company-policy rest before the duty, otherwise +4:00.
  The page asks when Extension is chosen, or works it out from the rest before.
- WOCL time zone: about 50 zones to choose from; pick the zone the crew is acclimatised to.
- Max FDP is rounded down to the whole minute; rest uses real dates instead of the ±12 h clock rule.

## Deploy

Every push to `main` deploys to the Cloudflare Worker `duty-chain` (keep that name in `wrangler.jsonc`).
Change the `?v=` number in `index.html` with every update so browsers load the new files.
If screenshot reading fails, check the Worker's Observability logs.

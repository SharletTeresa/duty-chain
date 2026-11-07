# Duty Chain

Browser-only duty and rest checker for a multi-day duty chain. It is ported from the
Excel "Duty" sheet (Duty_Neu) and gives the same results for the same inputs.

## Files

| File | What it does |
|---|---|
| `index.html` | Page skeleton |
| `styles.css` | Layout and light/dark themes |
| `airports.js` | ~17,000 airports (ICAO/IATA, position, winter UTC offset), from github.com/mwgg/Airports (MIT) |
| `rules.js` | All duty/rest rules and limits (`REF` = Reference Tables), leg estimates. No UI code. |
| `app.js` | Chain state, rendering, inputs, extra-column checkboxes |
| `worker.js` | Runs on Cloudflare: serves the site and `/api/read-schedule` (reads screenshots with Workers AI) |
| `wrangler.jsonc` | Cloudflare settings: Worker name, the website files, the AI binding |
| `.assetsignore` | Files that are not published as part of the website (worker.js, README, …) |

No build step and no dependencies. Open `index.html` in a browser to run it locally,
or use the VS Code "Live Server" extension.

## How the chain works

- The chain timeline at the top shows every duty in its own lane on one UTC time line: report, legs,
  turnarounds, check-out, WOCL, Max FDP (with the room left before it), FDP margin, and the rest
  between duties against the earliest check-in.
  - Type a check-in in a day's tab or drag its knob; drag either end of a leg for off-/on-block
    (arrow keys nudge a focused handle). Times snap to 5 min.
  - "+" at the end of a lane adds a 1:00 leg after a standard turnaround; "+ Add day" adds a duty
    at the earliest legal check-in.
  - Dragging toolbar: "Move whole leg" (drag a leg bar; a typed on-block moves with it),
    "Move whole duty" (drag a day's tab; every typed time of that day shifts together),
    "Magnetic snap" (snaps to Max FDP, earliest legal check-in/departure, standard turnaround,
    standard report and whole hours), snap step 1/5/15 min, and undo/redo (Ctrl+Z / Ctrl+Shift+Z).
  - While dragging, a bubble shows the new time, the change, FDP against Max FDP, and the rest buffer.
  - More toggles: "Ripple later legs" (later legs with fixed times move by the same amount),
    "Show original" (dashed outline of where things were before the drag), "Stay legal" (hard stop
    at Max FDP and minimum rest, with the reason shown), "Time cursor" (UTC + homebase local time
    under the pointer).
  - Always on: Shift = 1-minute steps, Alt = ignore the magnet, double-click a handle to type a
    time, Ctrl + scroll to zoom around the pointer, drag empty space to pan, auto-scroll at the edges.
  - Delete a leg: hover it and click the red ×, or right-click it → Delete leg (a day keeps at least
    one leg). Undo brings it back. Day cards also have × in each leg header.
  - Right-click a leg (or either end of it): edit off-/on-block, change type, insert a leg after it,
    reset its turnaround, open it in the day card, delete it. Right-click a day tab: zoom to the day,
    minimise/show its report, add a leg, delete the day.
  - Zoom: −/+ buttons, Ctrl + scroll, "Fit" (whole chain), or double-click a day tab to zoom to that
    duty. The overview strip under the timeline shows the whole chain; the blue box is what is on
    screen. Click or drag in it to move the view.
  - Pan = slide the view sideways: press on an empty spot of the timeline and drag left/right.
  - Magnetic snap flashes the target line when it catches.
  - Latest on-block (like the Excel "solve for latest on-block"): for each day, the latest the last
    leg can land. "FDP only" keeps FDP within Max FDP (re-worked for each time, so WOCL counts);
    "Rest only" keeps the next check-in at or after the earliest legal check-in (min rest + CP);
    "Binding" is whichever comes first, with the reason. The timeline always shows the binding one
    (green line + chip in the day's tab, hatched room up to it) next to the dashed Max FDP line;
    all three are in each day report.
    Magnetic snap also pulls the last on-block onto them.
  - The timeline and day cards are linked: hovering or working in one highlights the other, and
    clicking a leg jumps to it in its day card.
- Click a flight on the timeline: a dropdown with its type (Ferry / PAX / Lineage / Positioning), "Open day
  report", "Read screenshot into this leg" (or Ctrl+V while the dropdown is open), edit times, and
  "Split duty: break after this leg" with a preview of what it gives (Split 3:15, Break 2:45, or too short;
  and whether the next leg would be moved to the shortest Split). A second click closes it.
- Double-click a flight on the timeline: that day's own card (all inputs, leg columns, duty type, split box
  and the full report) opens right under its lane, and the later days move down to make room. It is the
  real card, moved up from the list (a placeholder marks its spot), so everything can be edited there
  and the timeline, card and chain table stay in step. ‹ › step through the days, "Back to the day list"
  returns it, × or clicking the same flight again closes it.
- Shared selection: hovering or working in a lane, a card or a chain-table row highlights the same day
  in all three; clicking a chain-table row opens that day under the timeline.
- Speed: page outputs are looked up once and cached, latest on-block only re-works the day and the next
  check-in (and only the dragged day while dragging), the overview redraws once per frame, and day cards
  off screen are skipped by the browser (content-visibility).
- index.html loads styles.css / *.js with ?v=YYYYMMDD. Change it with every update so browsers fetch
  the new files instead of a saved copy.
- Times switch (top of the page): UTC · Local (off-blocks in the departure airport's time, on-blocks
  and rest in the arrival airport's, with summer time from the airport's time zone). Typed times are
  always UTC; in Local a small blue "= 07:30 CET" under
  each typed time shows the converted time, and the timeline tab shows the local check-in.
- ICAO suggestions: typing in From / To lists matching ICAO codes with city and airport name;
  ↑ ↓ and Enter (or a click) pick one, and the cursor moves on to the next box.
- Paste a screenshot into a day: click anywhere in a day (its card, its rows in the chain table, or
  its lane in the timeline) and press Ctrl+V, or use that day's "Paste screenshot" button. Cloudflare
  Workers AI reads it on the website and the flights replace that day's legs straight away (times are
  read as UTC), with a short notice and Undo. A schedule with several dates fills the day with the first
  date and adds new days after it for the others. When the clipboard has no picture, "Paste screenshot"
  opens the reader, which also takes dropped files and pasted text (one flight per line: two airport
  codes and two times, optional date and type). A screenshot the AI reads as local time gets a warning.
- The chain table is at the top of the page; each day's legs are listed under its row (type, from, to,
  off, on) and can be edited there, added or removed. ▸ shows or hides a day's legs.
- WOCL TZ "Auto" (the default) uses CET in winter and CEST in summer from each duty's date
  (EU switch: last Sunday of March / October, 01:00 UTC). Any fixed zone can still be picked per day.
- Drag settings and the tips are folded behind "⚙ Drag settings" and "?" (or press ?).
- Night mode: the button top right cycles Auto (follows the computer) → Night → Day. The choice is
  remembered in the browser.
- Duty type (column I): Standard, Extension or Split duty (never both extension and split).
  Split duty follows the Excel "Split duty" sheet: pick the leg the break comes after; the 2nd check-in
  sits before the next leg. Gap = 2nd check-in − on-block before the break, counted + 0:30:
  ≥ 3:45 = Split (Max DP 18:00), ≥ 2:45 = Break (Max DP 14:00). FDP = both parts without the break,
  against the normal Max FDP (WOCL over the whole span, all sectors). Duty = first check-in to final
  check-out, against Max DP. Rest is based on the whole duty. A gap that is too short shows a red note
  and the day is calculated as a standard duty until the gap is long enough.
  - 2nd check-in "Locked": leg off-block − report time (typing an earlier time makes it custom);
    "Typed": its own time, like the Excel (the departure stays put). The switch applies to all days.
  - On the timeline: each day tab has a Duty type dropdown (Standard / Extension / Split duty), and
    right-clicking a leg offers "Split duty: break after this leg".
  - Timeline: purple dotted break with its own check-in knob, Max FDP line moved later by the break,
    purple Max DP line, and a Split/Break chip in the day tab. Latest on-block also respects Max DP.
- Each day card is one row of the Duty sheet. Legs are columns, read left to right.
- Day reports: Maximum FDP · Minimum rest · Check · Latest on-block. Margin, Margin w/o Ext and the
  rest Buffer are coloured pills (green OK, amber under 1:00, red short/over).
- Minimise a day with the arrow button in its header (or "Minimise all" / "Show all"): only the header
  and a one-line summary (CI, on-block, FDP + margin, rest buffer, latest on-block) stay. The choice
  is remembered; clicking a leg on the timeline opens a minimised day.
- Sectors = number of legs. On block = last leg's on-block. Times are UTC.
- Check-in is locked to leg 1 for Ferry, PAX and Positioning: check-in = leg 1 off-block minus the
  fixed report time (Ferry 0:30, PAX 1:00, Positioning 1:00). Changing either one moves the other
  (dragging leg 1, or its off-block). Lineage (1:30) stays free.
- For a longer check-in (maintenance etc.): right-click the day tab → Extra report +0:15 / +0:30 /
  +0:45 / +1:00, or type an earlier check-in, or drag the check-in knob. On Ferry, PAX and Positioning
  this is stored as an extra report (minutes before the standard report time, `ciExtra`), so the
  check-in moves with the departure; the day tab shows a "+0:45 rep" chip. "Reset" next to Check-in
  (or "Standard report" in the tab menu) goes back to the standard report time. A report shorter than
  the standard one shows a warning; a check-in after the departure is a violation.
- Company-policy (CP) rest is not added after a duty made up only of Positioning legs. It depends on
  today's duty, not on the next day's departure type (the Excel's "no CP before a Positioning
  departure" rule was wrong and is not used).
- No check-out after a Positioning leg: when the last leg of a duty is Positioning, CO = on-block
  and Duty = FDP (the 0:15 check-out is not added), so the rest also counts from on-block.
- Turnaround is the adjustable part: each leg after the first has a Turnaround field (blank = the
  standard turnaround, default 1:30). Dragging a leg's off-block on the timeline sets its turnaround.
- Blank times are calculated (shown in blue italics, typing a time overrides):
  - later off-blocks = previous on-block + that leg's turnaround
  - on-block = off-block + great-circle distance / block speed (450 kt) + allowance (0:20), rounded up to 5 min
- Time zones crossed (E) is calculated, not typed: the winter-time difference between the first
  departure and the last arrival airport, shown in the Check group. 4 h or more gives TZR.
- Scheduled check-in (AD) is an input on every day and is the same value as the next
  day's check-in. Departure type (AA) comes from the next day's leg 1.
- In the chain table, Check-in, On block, Sectors and Duty type (Standard / Extension / Split duty) can be set directly.
  Sectors is also in each day card (blank = number of legs); a typed number shows as an amber "N sect" chip in the timeline tab. On block sets the
  last leg's on-block; Sectors overrides the leg count for the sector deduction (blank = legs).
- Real dates are used, so rest across midnight and multi-day gaps is exact.
- The "Extra columns" checkboxes (bottom of each day, shared by all days) show the optional columns
  (J, K, L, P, S, T) inside their own group. FDP, Duty and WOCL overlap are always shown.
  The choice is remembered in the browser.

- Page layout: the chain table, timeline and day reports on the left, the Violations panel on the right
  (on top on narrow screens). It lists every limit broken in the chain (Max FDP, Max DP, minimum rest,
  split break too short, too many legs on an extended FDP, overlapping legs, check-in after departure,
  input errors), then a Watch list (margins under 1:00, short report, route gaps, missing airports).
  Click an item to open that day under its lane.
- Chain table: one TZR column (Yes / No; the time zones crossed are in its tooltip), WOCL overlap and
  deduction next to it under Check. WOCL TZ, HB, Departure type (AA, = leg 1 of the next day) and
  Scheduled check-in (AD, = the next day's check-in) can all be changed in the table.
- Day reports: the header shows two meters, FDP (used / Max FDP) and Rest (available / minimum rest +
  CP), each with its own pill; a split duty adds a DP meter. The timeline's rest chip shows the same
  available / required.
- Extended FDP leg limit (REF.Ext_MaxSectors*): 5 sectors without WOCL encroachment, 4 with up to 2:00,
  2 with more than 2:00 (WOCL overlap from check-in to on-block, in the WOCL TZ). Only on Extension
  duties. Breaking it gives the status EXCEEDS SECTORS.
- The chain opens on today: a saved chain whose Day 1 is in the past is moved forward (all days by the
  same number of days; Undo puts it back). "New chain" offers "Keep the schedule" (Day 1 = today) or
  "Clear everything".
- The timeline opens at 36 px per hour or more so flights are long enough to read and click; "Fit"
  shows the whole chain however small.

## Differences from Excel

- CP rest: skipped after a Positioning-only duty, instead of before a Positioning departure.
- Max FDP is rounded down to the whole minute (a 50 % WOCL deduction can give half minutes).
- Rest buffer uses real dates instead of the ±12 h clock rule, except for the last day's
  manually typed next check-in, which still uses the ±12 h rule.

## Deploy (GitHub + Cloudflare Workers)

The site runs as the Cloudflare Worker `duty-chain`, connected to the GitHub repo.

1. Every push to `main` deploys automatically. Cloudflare reads `wrangler.jsonc`: the website files are
   this folder, `/api/*` goes to `worker.js`, and `AI` is the Workers AI binding.
2. The name in `wrangler.jsonc` must stay `duty-chain` (the Worker's name in Cloudflare).
3. Workers AI is included in the free plan (a daily allowance); reading one screenshot uses a small part
   of it. Usage: Cloudflare dashboard → AI → Workers AI.
4. If reading fails, open the Worker → Observability (logs): each read logs the model used or the error.
5. `index.html` loads the files with `?v=YYYYMMDD`; change it with every update so browsers load the
   new files.

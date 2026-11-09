# Duty Chain

Browser-only FDP and rest checker for a chain of duties, ported from the Excel sheet Duty_Neu.
No build step: open `index.html` locally, or use the deployed Cloudflare Worker.

## Files

| File | Purpose |
|---|---|
| `index.html` | Page skeleton |
| `styles.css` | Layout, light and dark theme |
| `rules.js` | All limits (`REF`) and calculations; no UI code |
| `app.js` | State, chain table, timeline, day reports, violations, screenshot reader |
| `airports.js` | ~17,000 airports (ICAO/IATA, position, time zone), from github.com/mwgg/Airports (MIT) |
| `worker.js` | Cloudflare Worker: serves the site and `/api/read-schedule` (Workers AI vision) |
| `wrangler.jsonc` | Worker name, static files, AI binding |
| `.assetsignore` | Files not published |

## Using it

- **Times:** typed times are UTC. The UTC / Local switch only changes the display. A time earlier than the one
  before it is the next day.
- **Days:** each "Day" is one duty, not one calendar date; two duties can share a date.
- **Tabs:** one chain per tab. "New chain" opens a new tab, copies the chain, or clears it.
- **Timeline:**
  - Drag knobs and bars to change times.
  - Click a flight for its type, split, screenshot or add before/after.
  - Click the report bar to type the check-in.
  - Hover a day tab for a summary; click it for the full report; right-click it for more options.
  - "+" before the check-in or after the last leg adds a leg.
- **Move:** swaps a duty with the day before or after, or inserts a blank day. Dates stay with the day numbers.
- **Screenshots:** Ctrl+V anywhere goes to the open flight menu, the open "+" menu, or the day you are in.
  - Times are read as UTC.
  - Overlapping legs are re-paired.
  - A ground time of 10:45 or more starts a new duty.
- **Violations:** listed on the right, with a Watch list for margins under 1:00.

## Deploy

- **Push to deploy:** every push to `main` deploys the Worker `duty-chain`. Keep that name in `wrangler.jsonc`.
- **Cache:** raise the `?v=` number in `index.html` with every update.
- **Screenshot problems:** check the Worker's Observability logs.

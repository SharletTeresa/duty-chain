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

# Duty Chain

Duty Chain is a web-based planning tool for building chains of flight duties and checking them against the flight duty period (FDP), duty and rest limits of OM-A 7.4 and 7.5, together with company policy. All duty and rest calculations run in the browser.

## Features

- **Chain table**: one row per duty, with the key values of the Excel Duty sheet.
- **Chain timeline**: every duty on a single UTC time line, with drag handles for check-in, off-block, on-block and check-out.
- **Day reports**: the full calculation for each duty: Max FDP, minimum rest, latest on-block and earliest check-in.
- **Violations panel**: every limit exceeded in the chain, followed by values that are close to a limit.
- **Schedule reader**: reads flights from a screenshot or pasted text.

Times are entered in UTC. The **Local** view displays each airport's local time, including summer time.

## Duty and rest rules

The limits and rules applied by the website are listed in **[Duty and rest rules (PDF)](docs/duty-rest-rules.pdf)**. All values live in the `REF` table of `rules.js`; changing a value there changes every calculation.

## Architecture

```
  Browser
  index.html · styles.css · app.js · rules.js · airports.js
  (all duty and rest calculations run here)
        │                                   ▲
        │ POST /api/read-schedule           │ static files
        │ (screenshot only)                 │
        ▼                                   │
  Cloudflare Worker "duty-chain"  ──────────┘
  worker.js + static assets
        │
        │ HTTPS, API key from the AZURE_AI_KEY secret
        ▼
  Microsoft Azure OpenAI (Azure AI Foundry)
```

### Website

| File | Purpose |
|---|---|
| `index.html` | Page layout |
| `styles.css` | Styling |
| `app.js` | Page behaviour: chain, timeline, inputs and schedule reader |
| `rules.js` | Duty and rest rules, with all limits in the `REF` table |
| `airports.js` | Airport data: ICAO and IATA codes, coordinates and time zones |
| `worker.js` | Cloudflare Worker: serves the site and forwards screenshots for reading |
| `wrangler.jsonc` | Cloudflare configuration |
| `.assetsignore` | Files that are not published with the website |
| `docs/duty-rest-rules.pdf` | The duty and rest rules used by the website |

### Hosting and deployment

The website runs on **Cloudflare Workers** with static assets and is deployed automatically from this repository:

1. A change is committed to the `main` branch.
2. **Cloudflare Workers Builds** detects the commit and runs `npx wrangler deploy` from the repository root. There is no build step; the files are published as they are.
3. Wrangler reads `wrangler.jsonc`: it deploys `worker.js` as the Worker `duty-chain` and publishes every file in the repository root as the website, except those listed in `.assetsignore`.
4. The new version is normally live within a minute. Its status is shown in Cloudflare under **Workers & Pages → duty-chain → Deployments**.

- **Secret**: `AZURE_AI_KEY` is set once on the Worker in Cloudflare (or with `npx wrangler secret put AZURE_AI_KEY`). It is not stored in the repository and is never sent to the browser.
- **Caching**: after changing `app.js`, `rules.js` or `styles.css`, increase the matching `?v=` value in `index.html` so that browsers load the new version. Tabs that are already open keep the previous version until they are reloaded.

### Privacy and limits

- Only the screenshot is sent for reading. Duty and rest calculations never leave the browser.
- The Worker accepts requests from the website itself only and does not store the screenshot; its log records only the number of flights read or the error.
- The result is checked in the browser (airport codes, leg order, local-time conversion) and should always be reviewed before use.
- 4-letter ICAO codes: times in UTC, leg type PAX. 3-letter IATA codes: Positioning, with times as shown (local), converted to UTC by the website.

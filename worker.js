/*
 * worker.js — Duty Chain Cloudflare Worker.
 * Serves the static site and sends /api/read-schedule screenshots to
 * Microsoft Azure OpenAI / Foundry. Duty and rest calculations remain client-side.
 */

const AZURE_ENDPOINT = 'https://germanywestcentral.api.cognitive.microsoft.com';
const AZURE_DEPLOYMENT = 'dutychain-vision';
const SYSTEM = 'You read aircraft crew schedules from screenshots. Extract only the flight information visible in the screenshot. Do not invent flights or values.';
const PROMPT = `This is a screenshot of an aircraft crew schedule (one or more duty days).
It is a timeline (Gantt chart): each flight is a bar.

How to read the bars:
- The LEFT end of each bar gives the departure airport and the off-block time.
- The RIGHT end of each bar gives the arrival airport and the on-block time.
- Labels of neighbouring bars can sit close together: always take a bar's departure from its left end and its arrival from its right end.
- Time always moves forward: a leg never departs earlier than the previous leg arrives. A time that looks earlier than the one before it is on the next day.

Which legs to take:
- List every flight leg in time order (earliest first).
- Ground-time labels between bars, such as "15m ELLX" or "0h LYBE", are not relevant: they show how long the aircraft stays at that airport. They are not flights, and their ICAO code is not a departure or an arrival.
- Ignore names, crew codes, flight numbers, aircraft and any other text except ICAO codes and times.
- Do not invent flights. If a time is not shown, use null.

Check your answer:
- On each leg the on-block is after the off-block.
- Each leg departs after the previous leg arrives.
- Each leg always departs from the airport where the previous leg arrived.

Format:
- off = off-block time, on = on-block time, both 24-hour HH:MM.
- Airport codes are letters only.

Times and leg type, decided by each leg's airport-code format:
- 3-letter IATA codes (such as LHR): the leg is a proceedings / Positioning leg: type "Positioning". The off-block is LOCAL time at the departure airport and the on-block is LOCAL time at the arrival airport. These local times need to be converted to UTC: the website does this conversion, so return the times exactly as shown in the screenshot.
- 4-letter ICAO codes (such as EGLL): the times are UTC and must never be treated as local. The leg is a PAX leg: type "PAX" (the default).`;

const SCHEDULE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['legs', 'times'],
  properties: {
    legs: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['date', 'from', 'to', 'off', 'on', 'type'],
        properties: {
          date: { type: ['string', 'null'] },
          from: { type: ['string', 'null'] },
          to: { type: ['string', 'null'] },
          off: { type: ['string', 'null'] },
          on: { type: ['string', 'null'] },
          type: { type: ['string', 'null'], enum: ['PAX', 'Ferry', 'Positioning', 'Lineage', null] }
        }
      }
    },
    times: { type: 'string', enum: ['UTC', 'LT', 'unknown'] }
  }
};

const MAX_BYTES = 8 * 1024 * 1024;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/read-schedule') return readSchedule(request, env, url);
    return env.ASSETS.fetch(request);
  }
};

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
  });
}

async function readSchedule(request, env, url) {
  if (request.method !== 'POST') return json({ ok: false, error: 'Use POST.' }, 405);

  const site = request.headers.get('Sec-Fetch-Site');
  const origin = request.headers.get('Origin');
  if ((site && site !== 'same-origin') || (origin && safeHost(origin) !== url.host)) {
    return json({ ok: false, error: 'Not allowed.' }, 403);
  }

  if (Number(request.headers.get('content-length') || 0) > MAX_BYTES) {
    return json({ ok: false, error: 'The image is too large.' }, 413);
  }
  if (!env.AZURE_AI_KEY) {
    return json({ ok: false, error: 'Microsoft AI is not connected to this website yet (missing AZURE_AI_KEY secret).' }, 500);
  }

  let image;
  try {
    const body = await request.json();
    image = body && body.image;
  } catch (e) {
    return json({ ok: false, error: 'The request could not be read.' }, 400);
  }

  if (typeof image !== 'string' || !/^data:image\/(png|jpe?g|webp|gif);base64,/.test(image)) {
    return json({ ok: false, error: 'Send the picture as a PNG, JPEG, WEBP or GIF.' }, 400);
  }
  if (image.length > MAX_BYTES) return json({ ok: false, error: 'The image is too large.' }, 413);

  try {
    const out = await runAzure(env, image);
    const parsed = extractAzureJson(out);
    if (!parsed || !Array.isArray(parsed.legs)) throw new Error('No flight list in the Microsoft AI response.');
    console.log(JSON.stringify({ reader: 'ok', provider: 'azure', model: AZURE_DEPLOYMENT, legs: parsed.legs.length }));
    return json({ ok: true, model: AZURE_DEPLOYMENT, legs: parsed.legs, times: parsed.times || 'unknown' });
  } catch (e) {
    const msg = String(e && e.message ? e.message : e);
    console.log(JSON.stringify({ reader: 'error', provider: 'azure', error: msg }));
    return json({ ok: false, error: 'The AI could not read this picture. Try a sharper screenshot, or paste the text.', detail: [msg] }, 502);
  }
}

async function runAzure(env, image) {
  const response = await fetch(`${AZURE_ENDPOINT}/openai/v1/responses`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'api-key': env.AZURE_AI_KEY
    },
    body: JSON.stringify({
      model: AZURE_DEPLOYMENT,
      instructions: SYSTEM,
      input: [{
        role: 'user',
        content: [
          { type: 'input_text', text: PROMPT },
          { type: 'input_image', image_url: image, detail: 'high' }
        ]
      }],
      text: {
        format: {
          type: 'json_schema',
          name: 'duty_schedule',
          strict: true,
          schema: SCHEDULE_SCHEMA
        },
        verbosity: 'low'
      },
      reasoning: { effort: 'minimal' }
    })
  });

  const raw = await response.text();
  if (!response.ok) throw new Error(`Azure AI ${response.status}: ${raw.slice(0, 600)}`);
  try { return JSON.parse(raw); }
  catch (e) { throw new Error('Azure AI returned an unreadable response.'); }
}

function safeHost(origin) {
  try { return new URL(origin).host; } catch (e) { return ''; }
}

function extractAzureJson(out) {
  if (out && typeof out.output_text === 'string') {
    try { return JSON.parse(out.output_text); } catch (e) { /* inspect output items below */ }
  }
  if (out && Array.isArray(out.output)) {
    for (const item of out.output) {
      if (!item || !Array.isArray(item.content)) continue;
      for (const c of item.content) {
        if (c && typeof c.text === 'string') {
          try { return JSON.parse(c.text); } catch (e) { /* continue */ }
        }
      }
    }
  }
  return null;
}

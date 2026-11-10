/*
 * worker.js — runs on Cloudflare. It serves the website files, and answers one
 * extra address, /api/read-schedule, which sends a schedule screenshot to a
 * Workers AI vision model and returns the flights it read as JSON.
 * Nothing is stored: the image is only passed to the model and then forgotten.
 */

const SYSTEM = 'You read aircraft crew schedules from screenshots and reply with JSON only, no other text.';
const PROMPT = `This is a screenshot of an aircraft crew schedule (one or more duty days).
It is often a timeline (Gantt chart): each flight is a bar, with the departure airport and off-block time
written at the LEFT end of the bar (often above it) and the arrival airport and on-block time at the RIGHT end
(often below it). Labels of neighbouring bars can sit close together: always take a bar's departure from its
left end and its arrival from its right end.
List every flight leg in time order (earliest first).
Reply with ONLY one JSON object, exactly in this shape:
{"legs":[{"date":"YYYY-MM-DD or null","from":"departure airport code","to":"arrival airport code","off":"HH:MM","on":"HH:MM","type":"PAX, Ferry, Positioning, Lineage or null"}],"times":"UTC, LT or unknown"}
Rules:
- off = departure / off-block time, on = arrival / on-block time, both 24-hour HH:MM. Use null if a time is not shown.
- Check your answer: on each leg the on-block is after the off-block; each leg departs after the previous leg
  arrives (legs never overlap); a leg normally departs from the airport where the previous leg arrived.
- Ground times such as "15m ELLX" or "0h LYBE" between bars are not flights and not off/on times.
- Airport codes are always 4-letter ICAO codes (such as EGCC); copy them exactly as written. ICAO codes are
  letters only. Read each letter carefully: similar shapes are easily confused when blurred (Y/V/U, M/N/H, E/F, C/G,
  O/D/Q, I/L/T, B/8, S/5, P/R). The arrival airport of one leg is normally the departure airport of the next.
- "times" is "LT" only if the schedule says its times are local; "UTC" if it says UTC or Z; otherwise "unknown".
- Do not invent flights. Ignore names, crew codes, flight numbers, aircraft and any other text.`;

// Tried in order; if one fails or returns nothing usable, the next one is used.
const MODELS = [
  {
    id: '@cf/meta/llama-4-scout-17b-16e-instruct',
    input: img => ({
      messages: [
        { role: 'system', content: SYSTEM },
        { role: 'user', content: [{ type: 'text', text: PROMPT }, { type: 'image_url', image_url: { url: img } }] }
      ],
      max_tokens: 2000, temperature: 0
    })
  },
  {
    id: '@cf/meta/llama-3.2-11b-vision-instruct',
    license: true,   // Meta's licence has to be accepted once per account (done automatically below)
    input: img => ({
      messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: PROMPT }],
      image: img, max_tokens: 2000, temperature: 0
    })
  }
];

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
  // only the website itself may use the reader (stops other sites spending your AI allowance)
  const site = request.headers.get('Sec-Fetch-Site');
  const origin = request.headers.get('Origin');
  if ((site && site !== 'same-origin') || (origin && safeHost(origin) !== url.host)) {
    return json({ ok: false, error: 'Not allowed.' }, 403);
  }
  if (Number(request.headers.get('content-length') || 0) > MAX_BYTES) return json({ ok: false, error: 'The image is too large.' }, 413);
  if (!env.AI) return json({ ok: false, error: 'The AI is not connected to this website yet (missing AI binding).' }, 500);

  let image;
  try {
    const body = await request.json();
    image = body && body.image;
  } catch (e) {
    return json({ ok: false, error: 'The request could not be read.' }, 400);
  }
  if (typeof image !== 'string' || !/^data:image\/(png|jpe?g|webp|gif);base64,/.test(image)) {
    return json({ ok: false, error: 'Send the picture as a PNG or JPEG.' }, 400);
  }
  if (image.length > MAX_BYTES) return json({ ok: false, error: 'The image is too large.' }, 413);

  const problems = [];
  for (const m of MODELS) {
    try {
      const out = await runModel(env, m, image);
      const parsed = extractJson(out);
      if (parsed && Array.isArray(parsed.legs)) {
        console.log(JSON.stringify({ reader: 'ok', model: m.id, legs: parsed.legs.length }));
        return json({ ok: true, model: m.id, legs: parsed.legs, times: parsed.times || 'unknown' });
      }
      problems.push(`${m.id}: no flight list in the answer`);
      console.log(JSON.stringify({ reader: 'no-json', model: m.id, sample: String(textOf(out)).slice(0, 300) }));
    } catch (e) {
      problems.push(`${m.id}: ${e && e.message ? e.message : e}`);
      console.log(JSON.stringify({ reader: 'error', model: m.id, error: String(e && e.message ? e.message : e) }));
    }
  }
  return json({ ok: false, error: 'The AI could not read this picture. Try a sharper screenshot, or paste the text.', detail: problems }, 502);
}

async function runModel(env, m, image) {
  try {
    return await env.AI.run(m.id, m.input(image));
  } catch (e) {
    const msg = String(e && e.message ? e.message : e);
    if (m.license && /agree|licen[cs]e/i.test(msg)) {
      await env.AI.run(m.id, { prompt: 'agree' });   // accept the model licence once, then try again
      return await env.AI.run(m.id, m.input(image));
    }
    throw e;
  }
}

function safeHost(origin) {
  try { return new URL(origin).host; } catch (e) { return ''; }
}

// the model's answer as text, whatever shape it comes back in
function textOf(out) {
  if (out == null) return '';
  if (typeof out === 'string') return out;
  if (typeof out.response === 'string') return out.response;
  if (out.response && typeof out.response === 'object') return JSON.stringify(out.response);
  if (out.choices && out.choices[0] && out.choices[0].message) return String(out.choices[0].message.content || '');
  if (Array.isArray(out.legs)) return JSON.stringify(out);
  return JSON.stringify(out);
}

// find the JSON object in the answer (models sometimes add ``` fences or a sentence around it)
export function extractJson(out) {
  if (out && typeof out === 'object' && out.response && typeof out.response === 'object' && Array.isArray(out.response.legs)) return out.response;
  if (out && typeof out === 'object' && Array.isArray(out.legs)) return out;
  const t = textOf(out).replace(/```(?:json)?/gi, '');
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a >= 0 && b > a) {
    try { const o = JSON.parse(t.slice(a, b + 1)); if (o && Array.isArray(o.legs)) return o; } catch (e) { /* try the list on its own */ }
  }
  const la = t.indexOf('['), lb = t.lastIndexOf(']');
  if (la >= 0 && lb > la) {
    try { const legs = JSON.parse(t.slice(la, lb + 1)); if (Array.isArray(legs)) return { legs }; } catch (e) { /* nothing usable */ }
  }
  return null;
}

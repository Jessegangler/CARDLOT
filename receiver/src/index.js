/**
 * Always-online mailbox for eBay's account deletion notices (issue #462).
 *
 * eBay tells every app when someone closes their eBay account, and only at a public https address. CARDLOT runs on a
 * PC that has none, so eBay sends the notices here and CARDLOT picks them up. Nothing is judged here: checking eBay's
 * signature takes an eBay key, and this holds none. It logs nothing, because a notice names a person.
 * eBay's rules: https://developer.ebay.com/develop/guides/sell/marketplace-user-account-deletion
 */

const FOR_EBAY = "/ebay-closed-accounts";
const PICK_UP = "/pick-up";
const PICKED_UP = "/picked-up";

// A notice is well under 1 KB and its signature under 400 characters.
const MOST_NOTICE_BYTES = 8 * 1024;
const MOST_SIGNATURE_LENGTH = 2 * 1024;
const MOST_PICKED_UP_BYTES = 64 * 1024;
const NOTICES_PER_PICK_UP = 200;
const SHORTEST_PASSWORD = 32;
// CARDLOT makes the same token from the same password (backend/cardlot/ebay_notices.py). Change both or neither.
const TOKEN_PURPOSE = "cardlot ebay verification token|";

const CREATE_TABLE = `CREATE TABLE IF NOT EXISTS notices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  fingerprint TEXT NOT NULL UNIQUE,
  body TEXT NOT NULL,
  signature TEXT NOT NULL
)`;

export default {
  /** @param {Request} request @param {{ NOTICES: D1Database, PICK_UP_PASSWORD: string }} env */
  async fetch(request, env) {
    if ((env.PICK_UP_PASSWORD ?? "").length < SHORTEST_PASSWORD) {
      return say(503, `PICK_UP_PASSWORD must have at least ${SHORTEST_PASSWORD} characters.`);
    }
    const url = new URL(request.url);
    switch (`${request.method} ${url.pathname}`) {
      case `GET ${FOR_EBAY}`:
        return answerChallenge(url, env);
      case `POST ${FOR_EBAY}`:
        return keepNotice(request, env);
      case `GET ${PICK_UP}`:
        return (await isCardlot(request, env)) ? handOver(url, env) : say(401, "Wrong password.");
      case `POST ${PICKED_UP}`:
        return (await isCardlot(request, env)) ? deletePickedUp(request, env) : say(401, "Wrong password.");
      default:
        return say(404, "Nothing here.");
    }
  },
};

/** eBay checks that the address is ours: SHA-256 of its code, our token and the address, in that order. */
async function answerChallenge(url, env) {
  const code = url.searchParams.get("challenge_code");
  if (!code) return say(400, "No challenge_code.");
  const token = await sha256(TOKEN_PURPOSE + env.PICK_UP_PASSWORD);
  return Response.json({ challengeResponse: await sha256(code + token + url.origin + url.pathname) });
}

/** Keeps the notice exactly as it came, because eBay's signature is over these very characters. */
async function keepNotice(request, env) {
  const signature = request.headers.get("x-ebay-signature") ?? "";
  if (!signature || signature.length > MOST_SIGNATURE_LENGTH) return say(400, "No usable x-ebay-signature.");
  const bytes = await readAtMost(request, MOST_NOTICE_BYTES);
  if (bytes === null) return say(413, "Too big for a notice.");
  let body;
  try {
    body = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return say(400, "Not text.");
  }
  await env.NOTICES.prepare(CREATE_TABLE).run();
  // The same notice sent twice is kept once.
  await env.NOTICES.prepare("INSERT OR IGNORE INTO notices (fingerprint, body, signature) VALUES (?, ?, ?)")
    .bind(await sha256(`${signature}\n${body}`), body, signature)
    .run();
  return new Response(null, { status: 200 });
}

/** The oldest notices after number ``after``. They stay here until CARDLOT says that it is done with them. */
async function handOver(url, env) {
  await env.NOTICES.prepare(CREATE_TABLE).run();
  const after = Number(url.searchParams.get("after")) || 0;
  const { results } = await env.NOTICES.prepare(
    "SELECT id, body, signature FROM notices WHERE id > ? ORDER BY id LIMIT ?",
  )
    .bind(after, NOTICES_PER_PICK_UP)
    .all();
  return Response.json({ notices: results });
}

async function deletePickedUp(request, env) {
  const bytes = await readAtMost(request, MOST_PICKED_UP_BYTES);
  if (bytes === null) return say(413, "Too many at once.");
  let ids;
  try {
    ({ ids } = JSON.parse(new TextDecoder().decode(bytes)));
  } catch {
    ids = null;
  }
  if (!Array.isArray(ids) || !ids.every(Number.isInteger)) return say(400, 'Send {"ids": [1, 2]}.');
  await env.NOTICES.prepare(CREATE_TABLE).run();
  // As one JSON value, because D1 takes at most 100 values in a query.
  await env.NOTICES.prepare("DELETE FROM notices WHERE id IN (SELECT value FROM json_each(?))")
    .bind(JSON.stringify(ids))
    .run();
  return new Response(null, { status: 204 });
}

/** Compares hashes, so the time it takes says nothing about how much of the password was right. */
async function isCardlot(request, env) {
  const given = await sha256(request.headers.get("authorization") ?? "");
  const expected = await sha256(`Bearer ${env.PICK_UP_PASSWORD}`);
  let difference = 0;
  for (let i = 0; i < expected.length; i++) difference |= given.charCodeAt(i) ^ expected.charCodeAt(i);
  return difference === 0;
}

/** The request's body, or null as soon as it turns out to be bigger than ``most`` bytes. */
async function readAtMost(request, most) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request.body ?? []) {
    size += chunk.byteLength;
    if (size > most) return null;
    chunks.push(chunk);
  }
  return new Uint8Array(await new Blob(chunks).arrayBuffer());
}

async function sha256(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function say(status, words) {
  return new Response(words, { status });
}

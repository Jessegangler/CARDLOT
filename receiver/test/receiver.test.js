/** The receiver with a stand-in for Cloudflare's database: SQLite, which D1 is too. Made-up notices only. */

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { beforeEach, test } from "node:test";

import receiver from "../src/index.js";

const SITE = "https://notices.test";
const PASSWORD = "TEST-password-of-at-least-32-characters";
// The same figure is in backend/tests/test_closed_ebay_accounts.py: both sides must make the same token.
const TOKEN = "2af6e10706e5704a0ef0a3af4a0057a0a42b089541f8d50742fdc5ffa427fb07";

let env;

function standInForD1() {
  const db = new DatabaseSync(":memory:");
  return {
    prepare(sql) {
      let values = [];
      const query = {
        bind(...given) {
          values = given;
          return query;
        },
        run: async () => db.prepare(sql).run(...values),
        all: async () => ({ results: db.prepare(sql).all(...values) }),
      };
      return query;
    },
  };
}

beforeEach(() => {
  env = { NOTICES: standInForD1(), PICK_UP_PASSWORD: PASSWORD };
});

const ask = (path, options) => receiver.fetch(new Request(SITE + path, options), env);
const send = (body, signature = "TEST-signature") =>
  ask("/ebay-closed-accounts", { method: "POST", body, headers: { "x-ebay-signature": signature } });
const asCardlot = (path, options = {}) =>
  ask(path, { ...options, headers: { authorization: `Bearer ${PASSWORD}` } });
const waiting = async (after = 0) => (await (await asCardlot(`/pick-up?after=${after}`)).json()).notices;
const done = (ids) => asCardlot("/picked-up", { method: "POST", body: JSON.stringify({ ids }) });

test("answers eBay's check with the code, the token and the address, in that order", async () => {
  const answer = await ask("/ebay-closed-accounts?challenge_code=TEST-code");
  const expected = createHash("sha256").update(`TEST-code${TOKEN}${SITE}/ebay-closed-accounts`).digest("hex");
  assert.equal(answer.status, 200);
  assert.match(answer.headers.get("content-type"), /^application\/json/);
  assert.deepEqual(await answer.json(), { challengeResponse: expected });
});

test("the verification token is one eBay accepts", () => assert.match(TOKEN, /^[A-Za-z0-9_-]{32,80}$/));

test("keeps a notice exactly as it came until CARDLOT is done with it", async () => {
  const body = '{"notification": {"data":{"username":"TEST-é"} } }\n';
  assert.equal((await send(body)).status, 200);
  assert.equal((await send(body)).status, 200); // sent twice, kept once
  const [notice, ...others] = await waiting();
  assert.deepEqual([notice.body, notice.signature, others], [body, "TEST-signature", []]);
  assert.equal((await waiting()).length, 1);
  assert.equal((await done([notice.id])).status, 204);
  assert.equal((await done([notice.id])).status, 204);
  assert.deepEqual(await waiting(), []);
});

test("1,500 notices in a day all arrive", async () => {
  for (let i = 0; i < 1500; i++) assert.equal((await send(`{"TEST":${i}}`)).status, 200);
  const seen = new Set();
  for (let page = await waiting(); page.length; page = await waiting(page.at(-1).id)) {
    page.forEach((notice) => seen.add(notice.body));
    await done(page.map((notice) => notice.id));
  }
  assert.equal(seen.size, 1500);
  assert.deepEqual(await waiting(), []);
});

test("refuses what can't be a notice", async () => {
  assert.equal((await send("x".repeat(8 * 1024 + 1))).status, 413);
  assert.equal((await send("{}", "x".repeat(2 * 1024 + 1))).status, 400);
  assert.equal((await ask("/ebay-closed-accounts", { method: "POST", body: "{}" })).status, 400);
  assert.equal((await send(new Uint8Array([0xff, 0xfe]))).status, 400);
  assert.deepEqual(await waiting(), []);
});

test("only CARDLOT can pick up or delete", async () => {
  await send("{}");
  for (const headers of [{}, { authorization: "Bearer wrong" }, { authorization: PASSWORD }]) {
    assert.equal((await ask("/pick-up", { headers })).status, 401);
    const deleting = { method: "POST", body: '{"ids":[1]}', headers };
    assert.equal((await ask("/picked-up", deleting)).status, 401);
  }
  assert.equal((await waiting()).length, 1);
});

test("without a long password it does nothing at all", async () => {
  env.PICK_UP_PASSWORD = "short";
  assert.equal((await ask("/ebay-closed-accounts?challenge_code=TEST")).status, 503);
  assert.equal((await ask("/pick-up", { headers: { authorization: "Bearer short" } })).status, 503);
});

test("knows no eBay key, and writes no logs", () => {
  const folder = new URL("../src/", import.meta.url);
  const code = readdirSync(folder)
    .map((name) => readFileSync(new URL(name, folder), "utf8"))
    .join("\n");
  assert.doesNotMatch(code, /EBAY_CLIENT|client_secret|api\.ebay\.com|console\./i);
});

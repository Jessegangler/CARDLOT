/** The watcher with a stand-in for Cloudflare's database (SQLite, which D1 is too), CARDLOT and the messages. */

import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { beforeEach, test } from "node:test";

import watcher, { look } from "../src/index.js";

const MINUTE = 60 * 1000;
const START = Date.UTC(2026, 11, 26, 12);
const FULL = { text: "The server's disk is almost full.", shuts_out: false };
const SILENT = { text: "Business 2 doesn't answer.", shuts_out: true };

let env, now, sent, cardlot, alertsWork;

function standInForD1() {
  const db = new DatabaseSync(":memory:");
  const query = (sql, values = []) => ({
    bind: (...given) => query(sql, given),
    run: async () => db.prepare(sql).run(...values),
    all: async () => ({ results: db.prepare(sql).all(...values) }),
  });
  return { prepare: (sql) => query(sql) };
}

const says =
  (...problems) =>
  () =>
    Response.json({ problems });
const down = () => {
  throw new TypeError("TEST no answer");
};

beforeEach(() => {
  env = {
    STATE: standInForD1(),
    CARDLOT_ADDRESS: "https://cards.example.com",
    WATCH_PASSWORD: "TEST-password",
    ALERT_URL: "https://alerts.example.com/TEST",
  };
  [now, sent, cardlot, alertsWork] = [START, [], says(), true];
  globalThis.fetch = async (url, options) => {
    if (String(url) === env.ALERT_URL) {
      if (!alertsWork) return new Response("", { status: 429 });
      sent.push([options.headers.priority, options.body]);
      return new Response("");
    }
    assert.equal(String(url), "https://cards.example.com/api/watch");
    assert.equal(options.headers.authorization, "Bearer TEST-password");
    return cardlot();
  };
});

/** So many rounds of five minutes. */
async function rounds(times, answer = cardlot) {
  cardlot = answer;
  for (let i = 0; i < times; i++) {
    await look(env, now, async () => {});
    now += 5 * MINUTE;
  }
}

async function page() {
  const RealDate = Date.now;
  Date.now = () => now;
  try {
    const answer = await watcher.fetch(new Request("https://status.example.com/"), env);
    return await answer.text();
  } finally {
    Date.now = RealDate;
  }
}

test("a message goes out in the first round that CARDLOT is down, each hour, and when it works again", async () => {
  await rounds(3);
  assert.deepEqual(sent, []);
  await rounds(1, down);
  assert.deepEqual(sent, [["urgent", "CARDLOT is down: it doesn't answer."]]);
  assert.match(await page(), /CARDLOT is down since 2026-12-26 12:15 UTC/);
  await rounds(12);
  assert.equal(sent.length, 2);
  assert.match(sent[1][1], /for 60 minutes/);
  await rounds(1, says());
  assert.deepEqual(sent[2], ["default", "CARDLOT works again. It was down for 65 minutes."]);
  assert.match(await page(), /CARDLOT works\.[^]*2026-12-26 12:15 UTC: down for 65 minutes/);
});

test("one lost answer is nothing, and Caddy without CARDLOT behind it is down", async () => {
  let asked = 0;
  await rounds(1, () => (++asked === 1 ? down() : says()()));
  assert.deepEqual(sent, []);
  await rounds(1, () => new Response("", { status: 502 }));
  assert.equal(sent.length, 1);
});

test("a problem counts the second time, is said once a day, and once when it is solved", async () => {
  await rounds(1, says(FULL)); // gone again: an update
  await rounds(1, says());
  assert.deepEqual(sent, []);
  await rounds(200, says(FULL, SILENT));
  assert.deepEqual(sent, [
    ["default", FULL.text],
    ["urgent", SILENT.text],
  ]);
  assert.match(await page(), /Some businesses can't open CARDLOT/);
  await rounds(100);
  assert.equal(sent.length, 4);
  await rounds(1, says(FULL));
  assert.deepEqual(sent.at(-1), ["default", `Solved: ${SILENT.text}`]);
});

test("the status page tells nothing but whether CARDLOT works, and says so when the watcher stopped", async () => {
  await rounds(2, says(FULL));
  assert.match(await page(), /CARDLOT works\./);
  assert.doesNotMatch(await page(), /disk/);
  now += 20 * MINUTE;
  assert.match(await page(), /can't tell right now/);
  const other = await watcher.fetch(new Request("https://status.example.com/state"), env);
  assert.equal(other.status, 404);
});

test("a message that can't be sent goes out later", async () => {
  alertsWork = false;
  await rounds(1, down);
  alertsWork = true;
  await rounds(1);
  assert.deepEqual(sent, [["urgent", "CARDLOT is down: it doesn't answer."]]);
});

test("a wrong password isn't an outage, but we hear about it", async () => {
  await rounds(2, () => new Response("", { status: 404 }));
  assert.equal(sent.length, 1);
  assert.match(sent[0][1], /refuses the watcher's password/);
  assert.match(await page(), /CARDLOT works\./);
});

/**
 * Asks CARDLOT every five minutes whether everything works, sends us a message when it doesn't, and shows everyone a
 * status page (issue #445). It runs at another company than CARDLOT's server, so it still works when that is down.
 *
 * It knows no names: the server tells it only the numbers of businesses and what is wrong
 * (backend/cardlot/front_desk/watching.py). The status page shows only whether CARDLOT works.
 */

const ASK_WITHIN_MS = 20 * 1000;
const ASK_AGAIN_AFTER_MS = 30 * 1000;
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
// While it lasts: down is worth waking up for, the rest isn't.
const DOWN_AGAIN_AFTER = HOUR;
const PROBLEM_AGAIN_AFTER = DAY;
// A business closes for a minute during an update, so a problem counts when it is there twice in a row.
const TIMES_BEFORE_IT_COUNTS = 2;
const NOT_LOOKED_FOR = 16 * MINUTE;
const OUTAGES_SHOWN = 90 * DAY;
const MOST_UNSENT = 20;
const WRONG_PASSWORD = "CARDLOT works, but refuses the watcher's password, so other problems go unnoticed.";

const CREATE_TABLE = "CREATE TABLE IF NOT EXISTS watch (id INTEGER PRIMARY KEY CHECK (id = 1), state TEXT NOT NULL)";
const NOTHING_YET = {
  lookedAt: 0,
  downSince: 0,
  toldDownAt: 0,
  problems: {}, // by its words: { since, seen, toldAt, shutsOut }
  outages: [], // { from, to }
  unsent: [], // messages that couldn't be sent yet: { text, urgent }
};

export default {
  /** @param {{ STATE: D1Database, CARDLOT_ADDRESS: string, WATCH_PASSWORD: string, ALERT_URL: string, ALERT_TOKEN?: string }} env */
  async scheduled(_event, env) {
    await look(env, Date.now(), (ms) => new Promise((done) => setTimeout(done, ms)));
  },

  async fetch(request, env) {
    if (request.method !== "GET" || new URL(request.url).pathname !== "/") {
      return new Response("Nothing here.", { status: 404 });
    }
    return new Response(page(await load(env), Date.now()), {
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "max-age=60",
        "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'",
      },
    });
  },
};

export async function look(env, now, wait) {
  let answer = await ask(env);
  if (!answer) {
    await wait(ASK_AGAIN_AFTER_MS); // one lost answer is nothing yet
    answer = await ask(env);
  }
  const state = await load(env);
  state.lookedAt = now;
  if (answer) {
    isUp(state, now);
    follow(state, answer.problems, now);
  } else {
    isDown(state, now);
  }
  state.unsent = await send(env, state.unsent.slice(-MOST_UNSENT));
  await save(env, state);
}

/** What is wrong, or null when CARDLOT is down. */
async function ask(env) {
  try {
    const answer = await fetch(new URL("/api/watch", env.CARDLOT_ADDRESS), {
      headers: { authorization: `Bearer ${env.WATCH_PASSWORD}` },
      signal: AbortSignal.timeout(ASK_WITHIN_MS),
    });
    // The front desk says 404 to a wrong password. Caddy alone, without CARDLOT behind it, says 502.
    if (answer.status === 404) return { problems: [{ text: WRONG_PASSWORD, shuts_out: false }] };
    const said = answer.ok ? await answer.json() : null;
    return Array.isArray(said?.problems) ? said : null;
  } catch {
    return null;
  }
}

function isDown(state, now) {
  state.downSince ||= now;
  if (now - state.toldDownAt < DOWN_AGAIN_AFTER) return;
  const since = now === state.downSince ? "" : ` It has been like this for ${lasted(state.downSince, now)}.`;
  state.unsent.push({ text: `CARDLOT is down: it doesn't answer.${since}`, urgent: true });
  state.toldDownAt = now;
}

function isUp(state, now) {
  if (!state.downSince) return;
  state.unsent.push({ text: `CARDLOT works again. It was down for ${lasted(state.downSince, now)}.`, urgent: false });
  state.outages = [...state.outages, { from: state.downSince, to: now }].filter(({ to }) => now - to < OUTAGES_SHOWN);
  state.downSince = state.toldDownAt = 0;
}

function follow(state, problems, now) {
  const before = state.problems;
  state.problems = {};
  for (const { text, shuts_out: shutsOut } of problems) {
    const problem = before[text] ?? { since: now, seen: 0, toldAt: 0 };
    problem.seen += 1;
    problem.shutsOut = Boolean(shutsOut);
    if (problem.seen >= TIMES_BEFORE_IT_COUNTS && now - problem.toldAt >= PROBLEM_AGAIN_AFTER) {
      state.unsent.push({ text, urgent: problem.shutsOut });
      problem.toldAt = now;
    }
    state.problems[text] = problem;
  }
  for (const [text, { toldAt }] of Object.entries(before)) {
    if (toldAt && !state.problems[text]) state.unsent.push({ text: `Solved: ${text}`, urgent: false });
  }
}

/** Posts each message as plain text, which is what ntfy takes. Answers the ones to try again next time. */
async function send(env, messages) {
  const failed = [];
  for (const message of messages) {
    const headers = { title: "CARDLOT", priority: message.urgent ? "urgent" : "default" };
    if (env.ALERT_TOKEN) headers.authorization = `Bearer ${env.ALERT_TOKEN}`;
    try {
      const answer = await fetch(env.ALERT_URL, {
        method: "POST",
        headers,
        body: message.text,
        signal: AbortSignal.timeout(ASK_WITHIN_MS),
      });
      if (!answer.ok) failed.push(message);
    } catch {
      failed.push(message);
    }
  }
  return failed;
}

async function load(env) {
  await env.STATE.prepare(CREATE_TABLE).run();
  const { results } = await env.STATE.prepare("SELECT state FROM watch").all();
  return { ...structuredClone(NOTHING_YET), ...(results.length ? JSON.parse(results[0].state) : {}) };
}

async function save(env, state) {
  await env.STATE.prepare("INSERT OR REPLACE INTO watch (id, state) VALUES (1, ?)").bind(JSON.stringify(state)).run();
}

function headline(state, now) {
  if (now - state.lookedAt > NOT_LOOKED_FOR) return ["unknown", "We can't tell right now whether CARDLOT works."];
  if (state.downSince) return ["bad", `CARDLOT is down since ${clock(state.downSince)}. We know, and are on it.`];
  const shutOut = Object.values(state.problems).filter((each) => each.shutsOut && each.seen >= TIMES_BEFORE_IT_COUNTS);
  if (shutOut.length) return ["bad", "Some businesses can't open CARDLOT right now. We know, and are on it."];
  return ["good", "CARDLOT works."];
}

/** Nothing here comes from a visitor or from CARDLOT's answer, so there is nothing to escape. */
function page(state, now) {
  const [mood, words] = headline(state, now);
  const outages = state.outages.toReversed();
  const list = outages.map(({ from, to }) => `<li>${clock(from)}: down for ${lasted(from, to)}</li>`).join("");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="refresh" content="300">
<title>CARDLOT status</title>
<style>
:root { color-scheme: light dark; }
body { font: 1.05rem/1.5 system-ui, sans-serif; max-width: 38rem; margin: 3rem auto; padding: 0 1rem; }
.now { padding: 1rem 1.25rem; border-left: .4rem solid; font-size: 1.3rem; }
.good { border-color: #2e8b57; } .bad { border-color: #c0392b; } .unknown { border-color: #888; }
</style>
</head>
<body>
<h1>CARDLOT status</h1>
<p class="now ${mood}">${words}</p>
<p>${state.lookedAt ? `Last looked ${clock(state.lookedAt)}. It looks every five minutes.` : ""}</p>
<h2>The last 90 days</h2>
${list ? `<ul>${list}</ul>` : "<p>It was never down.</p>"}
</body>
</html>`;
}

const clock = (at) => `${new Date(at).toISOString().slice(0, 16).replace("T", " ")} UTC`;

function lasted(from, to) {
  const minutes = Math.max(1, Math.round((to - from) / MINUTE));
  if (minutes < 120) return `${minutes} minute${minutes === 1 ? "" : "s"}`;
  return `${Math.round(minutes / 60)} hours`;
}

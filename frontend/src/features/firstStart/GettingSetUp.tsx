// The "Getting set up" list (#441), on Home until it is done and always under Settings. A step ticks itself when the
// server sees that it is really there.

import { useEffect, useRef } from "react";
import { guideOf } from "../../lib/connections";
import { ADD_CARDS, BRING_IN_CARDS, ENTER_A_SALE, goTo, type AppLink } from "../../lib/goTo";
import { ErrorNote } from "../bookkeeping/ui";
import { useAction, useLoad } from "../bookkeeping/useLoad";
import { closeList, loadFirstStart, putStep, type SetupStep, type StepKey } from "./firstStartApi";
import { LookAround } from "./LookAround";
import "./firstStart.css";

interface StepWords {
  title: string;
  time: string;
  why: string;
  without: string;
  button: string;
  link: AppLink;
}

const USERS: AppLink = { screen: "settings", settings: "users" };
const FILE_FROM: Record<string, string> = {
  another_app: " Most apps can save your cards as an Excel or CSV file: look for “Export”.",
  xero: " Xero has no list of your cards, so use the sheet you keep them in.",
  quickbooks: " Use the sheet you keep your cards in, or export your products from QuickBooks.",
};
/** What to take along for the books. */
const BALANCES_FROM: Record<string, string> = {
  xero: " Xero's Trial Balance has it all in one file.",
  quickbooks: " QuickBooks' Trial Balance has it all in one file.",
  nothing: " You type a few amounts, such as what is in the bank.",
};

function wordsFor(key: StepKey, cameFrom: string): StepWords {
  switch (key) {
    case "cards":
      return cameFrom === "nothing"
        ? {
            title: "Add your first cards",
            time: "2 minutes",
            why: "With what you paid in CARDLOT, every sale shows its real profit.",
            without: "Nothing to sell or list until there is a card.",
            button: "Add cards",
            link: ADD_CARDS,
          }
        : {
            title: "Bring in your cards",
            time: "5 to 10 minutes",
            why: `Drop in your spreadsheet, and CARDLOT finds the columns. You see it all before anything is saved.${FILE_FROM[cameFrom] ?? ""}`,
            without: "You can also add cards one by one.",
            button: "Bring in a spreadsheet",
            link: BRING_IN_CARDS,
          };
    case "ebay":
      return {
        title: "Hook up eBay",
        time: "5 minutes",
        why: "Your orders and payouts come in by themselves, and you can list cards from here.",
        without: "You can still enter sales yourself, and bring in payouts as a file.",
        button: "Connect eBay",
        link: guideOf("ebay"),
      };
    case "bank":
      return {
        title: "Hook up your bank",
        time: "3 minutes",
        why: "See what came in and went out, next to your sales. CARDLOT can't move money.",
        without: "You can drop in files from your bank instead. Cards and sales don't need a bank.",
        button: "Your bank",
        link: { screen: "settings", settings: "connections" },
      };
    case "balances":
      return {
        title: "Your starting balances",
        time: "10 minutes",
        why: `So your reports start with what the business already had.${BALANCES_FROM[cameFrom] ?? ""} You can undo it until that month is locked.`,
        without: "Cards, sales and costs all work. Only the balance sheet isn't complete.",
        button: "Start your books",
        link: { screen: "bookkeeping", books: { tab: "imports", focus: null } },
      };
    case "people":
      return {
        title: "Invite your people",
        time: "1 minute each",
        why: "Everyone gets their own login, and sees only what you let them see.",
        without: "You can do everything by yourself.",
        button: "Invite someone",
        link: USERS,
      };
    case "accountant":
      return {
        title: "Invite your accountant",
        time: "1 minute",
        why: "They can look at everything and download reports, but not change anything.",
        without: "You can send them the year-end package instead.",
        button: "Invite your accountant",
        link: USERS,
      };
    case "sale":
      return {
        title: "Your first sale",
        time: "1 minute",
        why: "You see right away what you made on it.",
        without: "It ticks itself when your first sale comes in.",
        button: "Enter a sale",
        link: ENTER_A_SALE,
      };
  }
}

const isSettled = (step: SetupStep) => step.is_done || step.put === "skipped";

/** ``onHome``: there it goes away once everything is done or skipped. */
export function GettingSetUp({ onHome = false }: { onHome?: boolean }) {
  const list = useLoad(loadFirstStart);
  const change = useAction();
  const closed = useRef(false);
  const steps = list.data?.steps ?? [];
  const settled = steps.filter(isSettled).length;
  const isFinished = steps.length > 0 && settled === steps.length;

  useEffect(() => {
    if (!onHome || !isFinished || closed.current) return;
    closed.current = true;
    // It says so this once. Couldn't it be saved? Then it does the same the next time.
    closeList().catch(() => undefined);
  }, [onHome, isFinished]);

  if (!list.data) return list.error ? <ErrorNote text={list.error} /> : null;
  const inOrder = [
    ...steps.filter((step) => !isSettled(step) && step.put === "open"),
    ...steps.filter((step) => !isSettled(step) && step.put === "later"),
    ...steps.filter(isSettled),
  ];
  const first = inOrder[0];
  const put = (step: SetupStep, to: SetupStep["put"]) => void change.run(() => putStep(step.key, to), list.reload);

  return (
    <section className="card setup-list" aria-label="Getting set up">
      <div className="setup-head">
        <h2 className="h2">Getting set up</h2>
        <span className="first-count">
          {settled} of {steps.length} done
        </span>
      </div>
      <p className="set-about">
        {isFinished
          ? "That was everything. You find this list under Settings › Getting set up."
          : "In any order. Everything else works meanwhile, and each step ticks itself when it is done."}
      </p>
      <ul>
        {inOrder.map((step) => {
          const words = wordsFor(step.key, list.data?.came_from ?? "");
          return isSettled(step) ? (
            <li key={step.key} className="setup-settled">
              <span aria-hidden="true">{step.is_done ? "✓" : "–"}</span>
              <span>
                {words.title} <span className="set-about">{step.is_done ? "Done" : "Skipped"}</span>
              </span>
              {step.is_done ? null : (
                <button className="linkish" disabled={change.busy} onClick={() => put(step, "open")}>
                  Do it after all
                </button>
              )}
            </li>
          ) : (
            <li key={step.key}>
              <details open={step === first}>
                <summary>
                  <b>{words.title}</b>
                  <span className="set-about">{step.put === "later" ? "Later" : words.time}</span>
                </summary>
                <p>{words.why}</p>
                <p className="set-about">Without it: {words.without}</p>
                <div className="setup-buttons">
                  <button className="btn" onClick={() => goTo(words.link)}>
                    {words.button}
                  </button>
                  {step.put === "later" ? null : (
                    <button className="btn2" disabled={change.busy} onClick={() => put(step, "later")}>
                      Do it later
                    </button>
                  )}
                  <button className="btn2" disabled={change.busy} onClick={() => put(step, "skipped")}>
                    Skip
                  </button>
                </div>
              </details>
            </li>
          );
        })}
      </ul>
      <LookAround />
      <ErrorNote text={change.error || list.error} />
    </section>
  );
}

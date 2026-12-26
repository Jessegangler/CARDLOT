// What isn't in the books yet: entries waiting to be sent, ones the server refused, and what is half typed on other
// devices, which can be picked up here.

import type { TaxRule } from "../../lib/salesTax";
import { formatCents } from "../inventory/purchase/purchaseLogic";
import type { UnfinishedEntry } from "../inventory/showMode/showModeLogic";
import { describeEntry, isStarted, openedHere, type EntryKind, type WaitingEntry } from "./entries";
import type { Entries } from "./useEntries";

const NAMES: Record<EntryKind, string> = { sale: "sale", buy: "buy", trade: "trade" };

interface UnbookedEntriesProps {
  /** The sales tax where the show is. */
  tax: TaxRule;
  entries: Entries;
  /** Half typed on other devices. */
  elsewhere: UnfinishedEntry[];
  busy: boolean;
  offline: boolean;
  run: (work: () => Promise<void>, after?: () => void) => Promise<void>;
  /** Shows the boxes an entry was opened in. */
  open: (kind: EntryKind) => void;
}

export function UnbookedEntries({ tax, entries, elsewhere, busy, offline, run, open }: UnbookedEntriesProps) {
  // An entry opens in the same boxes, so one that is half typed there has to be finished first.
  const typing = (kind: EntryKind) => isStarted(kind, entries.drafts);
  const hint = (kind: EntryKind) =>
    typing(kind) ? `Finish or clear the ${NAMES[kind]} you are typing first` : undefined;
  const isOnlyHere = (entry: WaitingEntry) => entries.onlyHere.includes(entry.draft.id);
  return (
    <>
      {[...entries.waiting].reverse().map((entry) => (
        <Line tax={tax} key={entry.draft.id} entry={entry} failed={entry.problem !== ""}>
          <small role={entry.problem ? "alert" : undefined}>
            {entry.problem ? `Not saved. ${entry.problem}` : offline ? "Waiting for the connection" : "Saving…"}
          </small>
          {entry.problem || offline ? (
            <small>{isOnlyHere(entry) ? "Only on this screen" : "Kept on this device"}</small>
          ) : null}
          {entry.problem ? (
            <span className="show-mode-row">
              <button className="btn" onClick={() => entries.tryAgain(entry)}>
                Try again
              </button>
              <button
                className="btn2"
                disabled={typing(entry.kind)}
                title={hint(entry.kind)}
                onClick={() => {
                  entries.fix(entry);
                  open(entry.kind);
                }}
              >
                Fix
              </button>
            </span>
          ) : null}
        </Line>
      ))}
      {elsewhere.map((entry) => {
        const { kind } = entry;
        const draft = openedHere(entry)?.[kind];
        return draft ? (
          <Line tax={tax} key={entry.client_id} entry={{ kind, draft } as WaitingEntry}>
            <small>
              Unfinished {NAMES[kind]}
              {entry.by ? `, ${entry.by}` : ""} on another {entry.device}
            </small>
            <span className="show-mode-row">
              <button
                className="btn2"
                disabled={busy || typing(kind)}
                title={hint(kind)}
                onClick={() =>
                  void run(
                    () => entries.takeOver(entry),
                    () => open(kind),
                  )
                }
              >
                Go on with it here
              </button>
            </span>
          </Line>
        ) : null;
      })}
    </>
  );
}

function Line(props: { tax: TaxRule; entry: WaitingEntry; failed?: boolean; children: React.ReactNode }) {
  const { tax, entry, failed, children } = props;
  const { what, cents, paid } = describeEntry(entry, tax);
  return (
    <div className={failed ? "show-mode-line show-mode-failed" : "show-mode-line"}>
      <div className="show-mode-what">
        {what.map((each, index) => (
          <div key={index}>{each}</div>
        ))}
        {children}
      </div>
      <span className="show-mode-paid">
        {cents ? formatCents(cents) : ""}
        <small>{paid}</small>
      </span>
    </div>
  );
}

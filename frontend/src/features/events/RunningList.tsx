// Everything that happened at a card show in one list, newest first. A line opens what was typed, to change it, also
// when it is in the books already and after the show is finished. A changed line keeps what it was before.

import { useState } from "react";
import { cardLinkAtShow } from "../inventory/cards/cardLink";
import type { ViewProps } from "../../app/types";
import { serverTime } from "../../lib/serverTime";
import { can } from "../../lib/whoIsIn";
import { useAction } from "../bookkeeping/useLoad";
import { formatCents } from "../inventory/purchase/purchaseLogic";
import { undoBuy, undoSale } from "../inventory/showMode/showModeApi";
import type { OpenShow } from "../inventory/showMode/showModeLogic";
import type { Update } from "./CardShowPage";
import { ChangeEntry } from "./ChangeEntry";
import { filterRows, KIND_LABELS, rowsOf, type Kind, type ListRow } from "./runningListLogic";

interface RunningListProps extends ViewProps {
  show: OpenShow;
  update: Update;
  hideCosts: boolean;
}

const timeOf = (iso: string) => serverTime(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

export function RunningList({ v, show, update, hideCosts }: RunningListProps) {
  const [kind, setKind] = useState<Kind | "">("");
  const [text, setText] = useState("");
  const [changing, setChanging] = useState<ListRow | null>(null);
  const { busy, error, run } = useAction();
  const rows = rowsOf(show);
  const shown = filterRows(rows, kind, text);
  const undo = ({ id, kind }: ListRow) => update(() => (kind === "sold" ? undoSale : undoBuy)(show.id, id));

  return (
    <section aria-label="Everything so far">
      <div className="lbl show-mode-list-head">
        Everything so far ({rows.length}){rows.length ? ". Tap a line to change it." : ""}
      </div>
      {rows.length ? (
        <div className="show-mode-row events-filter">
          <select className="in" aria-label="Type" value={kind} onChange={(e) => setKind(e.target.value as Kind | "")}>
            <option value="">Everything</option>
            {Object.entries(KIND_LABELS).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
          <input
            className="in"
            aria-label="Search the list"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Person or card"
          />
        </div>
      ) : null}
      {error ? (
        <div role="alert" className="purchase-error">
          {error}
        </div>
      ) : null}
      {rows.length && !shown.length ? <div>Nothing matches.</div> : null}
      {shown.map((row) => (
        <div key={row.id} className="show-mode-line">
          <div className="show-mode-what">
            <button
              className="events-line"
              disabled={!can(row.kind === "sold" ? "sell" : "buy")}
              aria-label={`Change ${KIND_LABELS[row.kind]}: ${row.cards.join(", ")}`}
              onClick={() => setChanging(row)}
            >
              <small>
                {timeOf(row.at)} · <b>{KIND_LABELS[row.kind]}</b>
                {row.person ? ` · ${row.person}` : ""}
              </small>
              {row.cards.map((card, index) => (
                <span key={index}>{card}</span>
              ))}
              {row.gave.length ? <small>For our {row.gave.join(", ")}</small> : null}
              {row.wasListed ? (
                <small>
                  <b>Marked Listed. Check eBay.</b>
                </small>
              ) : null}
            </button>
            {row.known.map(({ serial, description }) => (
              <small key={serial}>
                {/* Card details shows what we paid, so while costs are hidden only the picture shows. */}
                <span {...cardLinkAtShow({ id: serial, title: description }, hideCosts)}>{serial}</span>{" "}
              </small>
            ))}
            {row.changes.length ? (
              <details className="events-changes">
                <summary>Changed</summary>
                {row.changes.map((change) => (
                  <small key={change.at}>
                    {timeOf(change.at)}
                    {change.by ? `, ${change.by}` : ""}. It was: {change.was}
                  </small>
                ))}
              </details>
            ) : null}
          </div>
          <span className="show-mode-paid">
            {row.kind === "even" ? "Even" : formatCents(row.cents)}
            <small>{row.paid}</small>
          </span>
          <button
            hidden={!can(row.kind === "sold" ? "refund" : "buy")}
            className="btn2"
            aria-label={`Undo ${KIND_LABELS[row.kind]}: ${row.cards.join(", ")}`}
            disabled={busy}
            onClick={() => void run(() => undo(row))}
          >
            Undo
          </button>
        </div>
      ))}
      {changing ? (
        <ChangeEntry
          v={v}
          show={show}
          entry={changing.entry}
          hideCosts={hideCosts}
          update={update}
          close={() => setChanging(null)}
        />
      ) : null}
    </section>
  );
}

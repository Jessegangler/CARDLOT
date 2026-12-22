// The bar for changing many cards at once (#147). Fill in only what should change, check the summary, then save.
// All the cards change or none; the server names any card it refuses. Undo is offered right after saving.

import { useState, type FormEvent } from "react";
import { bulkEdit, type BulkResult, type CardRow } from "./cardsApi";
import { EMPTY_FORM, changesFrom, describe, preview, refused, type BulkChanges, type BulkForm } from "./bulkEditLogic";

/** How many cards the check shows old and new values for. */
const PREVIEWED = 4;

interface BulkEditBarProps {
  cards: CardRow[];
  close: () => void;
  saved: (result: BulkResult, summary: string) => void;
}

export function BulkEditBar({ cards, close, saved }: BulkEditBarProps) {
  const [form, setForm] = useState<BulkForm>(EMPTY_FORM);
  const [checking, setChecking] = useState<BulkChanges | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (field: keyof BulkForm) => (value: string) => {
    setForm({ ...form, [field]: value });
    setChecking(null);
    setProblem(null);
  };
  const count = `${cards.length} card${cards.length === 1 ? "" : "s"}`;

  /** The first Enter: read the form and show what will change, or why it can't. */
  const check = () => {
    const made = changesFrom(form);
    if ("problem" in made) {
      setProblem(made.problem);
      return;
    }
    const wontChange = refused(cards, made.changes);
    if (wontChange.length) {
      const named = wontChange
        .slice(0, 5)
        .map((card) => card.serial)
        .join(", ");
      const more = wontChange.length > 5 ? ` and ${wontChange.length - 5} more` : "";
      setProblem(`These can't change, so nothing will: ${named}${more}. Unselect them first.`);
      return;
    }
    setChecking(made.changes);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (!checking) {
      check();
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      const result = await bulkEdit(
        cards.map((card) => card.id),
        checking,
      );
      saved(result, describe(checking));
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "Nothing was changed.");
      setChecking(null);
    } finally {
      setBusy(false);
    }
  };

  const listedHere = cards.some((card) => card.status === "listed");
  return (
    <form
      className="card bulk-bar"
      aria-label="Change the selected cards"
      onSubmit={submit}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          if (checking) setChecking(null);
          else close();
        }
      }}
    >
      <div className="bulk-bar-head">
        <b>Change {count}</b>
        <span className="bulk-bar-hint">
          Only what you fill in changes. Enter checks, Enter again saves, Esc cancels.
        </span>
      </div>
      <div className="bulk-fields">
        <label className="bulk-price">
          <span className="lbl">Asking price</span>
          <span className="bulk-price-row">
            <select
              className="in"
              aria-label="Set the price or move it"
              value={form.priceMode}
              onChange={(e) => set("priceMode")(e.target.value)}
            >
              <option value="set">Set to $</option>
              <option value="percent">Move by %</option>
            </select>
            <input
              className="in"
              autoFocus
              inputMode="decimal"
              placeholder={form.priceMode === "set" ? "24.99" : "-10"}
              value={form.price}
              onChange={(e) => set("price")(e.target.value)}
            />
          </span>
        </label>
        <Field label="Listed date" type="date" value={form.listedDate} change={set("listedDate")} />
        <Field label="Location" value={form.location} change={set("location")} />
        <Field label="Assigned to" value={form.assignedTo} change={set("assignedTo")} />
        <Field label="Lot" value={form.lot} change={set("lot")} />
        <Field label="Sport" value={form.sport} change={set("sport")} />
        <label>
          <span className="lbl">Status</span>
          <select className="in" value={form.status} onChange={(e) => set("status")(e.target.value)}>
            <option value="">Leave it</option>
            <option value="hold">Hold</option>
            <option value="listed">Listed</option>
          </select>
        </label>
      </div>
      <div className="bulk-note">
        Sold, At grader and Lost go through their own screens, which book them. Cost and purchase date never change
        here.
        {listedHere ? " Changing the status or price here doesn't change anything on eBay." : ""}
      </div>
      {checking ? (
        <div className="bulk-check" role="status">
          <b>
            Change {count}: {describe(checking)}
          </b>
          <ul>
            {cards.slice(0, PREVIEWED).map((card) => (
              <li key={card.id}>
                <span className="card-table-serial">{card.serial}</span> {preview(card, checking).join("; ")}
              </li>
            ))}
            {cards.length > PREVIEWED ? <li>and {cards.length - PREVIEWED} more</li> : null}
          </ul>
        </div>
      ) : null}
      {problem ? (
        <div role="alert" className="purchase-error">
          {problem}
        </div>
      ) : null}
      <div className="bulk-actions">
        <button className="btn" type="submit" disabled={busy}>
          {busy ? "Saving…" : checking ? `Save ${count}` : "Check"}
        </button>
        <button className="btn2" type="button" onClick={checking ? () => setChecking(null) : close}>
          {checking ? "Back" : "Cancel"}
        </button>
      </div>
    </form>
  );
}

interface FieldProps {
  label: string;
  value: string;
  change: (value: string) => void;
  type?: string;
}

function Field({ label, value, change, type = "text" }: FieldProps) {
  return (
    <label>
      <span className="lbl">{label}</span>
      <input className="in" type={type} value={value} onChange={(e) => change(e.target.value)} />
    </label>
  );
}

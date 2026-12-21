// Card details for a real card (GET /api/inventory/cards/:id), opened from the card table.
// Locked by default. "Edit" unlocks every field a person may change. The sport can be picked in its box or with
// the ball badge at the top (tap it while editing). "Lock and save" saves and flashes each changed field gold.
// Cost and status are shown but never edited here: they change only through bookkeeping events.
// BACKEND (issue #49): saving needs PUT /api/inventory/cards/:id. Until then `CARD_EDIT_READY` is off: the lock
// and the gold check work, and the screen says plainly that the change is not saved yet.

import { useState, type ReactElement } from "react";
import { ApiError } from "../../../lib/apiClient";
import { useLoad } from "../../bookkeeping/useLoad";
import "../inventory.css";
import { formatCents } from "../purchase/purchaseLogic";
import {
  ASSIGNED_TO,
  FIELD_LABELS,
  SPORTS,
  changedFields,
  sportIcon,
  draftOf,
  draftProblems,
  updateBody,
  type CardDraft,
  type CardRecord,
  type EditableField,
} from "./cardEditLogic";
import { loadCard, saveCard } from "./cardsApi";
import { STATUS_LABELS } from "./cardTableLogic";

/** Off until the server can save card edits (issue #49). */
const CARD_EDIT_READY = false;

const TEXT_FIELDS: EditableField[] = ["description", "lot", "location"];
const DATE_FIELDS: EditableField[] = ["purchase_date", "listed_date"];

interface Props {
  cardId: number;
  onClose: () => void;
  /** Tells the table to load again after a save. */
  onSaved: () => void;
}

export function CardDetails({ cardId, onClose, onSaved }: Props) {
  const loaded = useLoad(() => loadCard(cardId), String(cardId));
  const [shown, setShown] = useState<CardRecord | null>(null);
  const [draft, setDraft] = useState<CardDraft | null>(null);
  const [flash, setFlash] = useState<{ fields: EditableField[]; run: number }>({ fields: [], run: 0 });
  const [notSaved, setNotSaved] = useState(false);
  const [pickingSport, setPickingSport] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const card = shown ?? loaded.data;
  if (!card) {
    return (
      <div className="purchase-overlay">
        <div className="card purchase-card">{loaded.error || "Loading the card…"}</div>
      </div>
    );
  }

  const editing = draft !== null;
  const values = draft ?? draftOf(card);
  const problems = draft ? draftProblems(draft) : [];

  const unlock = () => {
    setDraft(draftOf(card));
    setError(null);
  };

  const lockAndSave = async () => {
    if (!draft || problems.length > 0) return;
    const fields = changedFields(card, draft);
    setBusy(true);
    setError(null);
    try {
      let next: CardRecord = card;
      if (fields.length > 0 && CARD_EDIT_READY) {
        next = await saveCard(card.id, updateBody(card, draft));
        onSaved();
      } else if (fields.length > 0) {
        // Shown on screen only, so the change can be checked; the server can't keep it yet.
        next = { ...card, ...updateBody(card, draft) } as CardRecord;
      }
      setShown(next);
      setDraft(null);
      setPickingSport(false);
      setNotSaved(fields.length > 0 && !CARD_EDIT_READY);
      setFlash({ fields, run: flash.run + 1 });
    } catch (problem) {
      setError(problem instanceof ApiError ? problem.message : "Something went wrong. Try again.");
    }
    setBusy(false);
  };

  const field = (name: EditableField, input: ReactElement, display: string) => (
    <label
      key={`${name}-${flash.run}`}
      className={flash.fields.includes(name) ? "card-field card-field-changed" : "card-field"}
    >
      <span className="lbl">{FIELD_LABELS[name]}</span>
      {editing ? input : <span className="card-field-value">{display || "—"}</span>}
    </label>
  );
  const set = (name: EditableField, value: string) => draft && setDraft({ ...draft, [name]: value });
  const textInput = (name: EditableField, type = "text") => (
    <input className="in" type={type} value={values[name]} onChange={(e) => set(name, e.target.value)} />
  );
  const pick = (name: EditableField, options: string[]) => (
    <select className="in" value={values[name]} onChange={(e) => set(name, e.target.value)}>
      {[...new Set(["", ...options, values[name]])].map((option) => (
        <option key={option} value={option}>
          {option || "—"}
        </option>
      ))}
    </select>
  );

  return (
    <div className="purchase-overlay">
      <div className="card purchase-card">
        <div className="purchase-head">
          <div>
            <div className="card-table-serial">{card.serial}</div>
            <span className={`chip card-status card-status-${card.status}`}>
              {STATUS_LABELS[card.status as keyof typeof STATUS_LABELS] ?? card.status}
            </span>
          </div>
          <div className="card-details-actions">
            <div className="card-sport">
              <button
                key={`sport-${flash.run}`}
                className={[
                  "card-sport-badge",
                  editing ? "editing" : "",
                  values.sport ? "" : "none",
                  flash.fields.includes("sport") ? "card-field-changed" : "",
                ].join(" ")}
                onClick={() => editing && setPickingSport(!pickingSport)}
                aria-label={`Sport: ${values.sport || "none"}.${editing ? " Tap to change." : " Edit to change."}`}
                title={values.sport || "No sport"}
              >
                {sportIcon(values.sport)}
              </button>
              {editing && pickingSport ? (
                <div className="card-sport-pick">
                  {SPORTS.map((sport) => (
                    <button
                      key={sport.name}
                      className={sport.name === values.sport ? "card-sport-option on" : "card-sport-option"}
                      onClick={() => {
                        set("sport", sport.name);
                        setPickingSport(false);
                      }}
                    >
                      <span className="card-sport-option-icon">{sport.icon}</span>
                      <span>{sport.name || "No sport"}</span>
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
            {editing ? (
              <button className="btn" disabled={problems.length > 0 || busy} onClick={lockAndSave}>
                {busy ? "Saving…" : "🔓 Lock and save"}
              </button>
            ) : (
              <button className="btn2" onClick={unlock}>
                🔒 Edit
              </button>
            )}
            <button className="btn2" onClick={onClose} aria-label="Close">
              ✕
            </button>
          </div>
        </div>

        <div className="card-details-grid">
          {field("description", textInput("description"), card.description)}
          {field(
            "sport",
            pick(
              "sport",
              SPORTS.map((sport) => sport.name),
            ),
            card.sport ? `${sportIcon(card.sport)} ${card.sport}` : "",
          )}
          {TEXT_FIELDS.slice(1).map((name) => field(name, textInput(name), values[name]))}
          {DATE_FIELDS.map((name) => field(name, textInput(name, "date"), values[name]))}
          {field(
            "listed_price",
            textInput("listed_price"),
            card.listed_price_cents === null ? "" : formatCents(card.listed_price_cents),
          )}
          {field("assigned_to", pick("assigned_to", ASSIGNED_TO), card.assigned_to)}
          <div className="card-field">
            <span className="lbl">Total cost (changes only through bookkeeping)</span>
            <span className="card-field-value">
              {formatCents(card.cost_cents)}
              {card.group_count > 1 ? ` for ${card.group_count} cards` : ""}
            </span>
          </div>
          <div className="card-field">
            <span className="lbl">Times shown on Whatnot</span>
            <span className="card-field-value">{card.times_shown}</span>
          </div>
        </div>

        {flash.run > 0 && !editing ? (
          <div className={notSaved ? "purchase-warning" : "lbl"}>
            {flash.fields.length === 0
              ? "Locked. Nothing changed."
              : notSaved
                ? `Changed ${flash.fields.length} field(s), shown in gold. Not saved yet: the server can't save edits.`
                : `Saved ${flash.fields.length} field(s), shown in gold. Check they're right.`}
          </div>
        ) : null}
        {problems.map((problem) => (
          <div key={problem} role="alert" className="purchase-error">
            {problem}
          </div>
        ))}
        {error ? (
          <div role="alert" className="purchase-error">
            {error}
          </div>
        ) : null}
      </div>
    </div>
  );
}

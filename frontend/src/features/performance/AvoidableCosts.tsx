// Performance › Fees and expenses: the money we could have kept, and under it what we learned from it. The lost cards
// and the sales that fees ate come from the records, over all time; the partners can add their own to both.

import { useState, type FormEvent } from "react";
import { useAction, useLoad } from "../bookkeeping/useLoad";
import {
  addNote,
  deleteNote,
  loadAvoidableCosts,
  type AvoidableCost,
  type ExpenseNote,
  type NoteKind,
} from "./avoidableCostsApi";
import { dayLabel } from "./dateRange";
import { readTarget } from "./goalLogic";
import { MAILING_LESSONS } from "./mailingLessons";
import { Problem } from "./page";
import { money } from "./salesLogic";

export function AvoidableCosts() {
  const loaded = useLoad(loadAvoidableCosts);
  if (!loaded.data) return <Problem error={loaded.error} />;
  const { costs, notes } = loaded.data;
  return (
    <>
      <Problem error={loaded.error} />
      <CostList costs={costs} notes={notes.filter((note) => note.kind === "cost")} changed={loaded.reload} />
      <Lessons notes={notes.filter((note) => note.kind === "lesson")} changed={loaded.reload} />
    </>
  );
}

interface BoxProps {
  notes: ExpenseNote[];
  changed: () => void;
}

function CostList({ costs, notes, changed }: BoxProps & { costs: AvoidableCost[] }) {
  const lost = costs.filter((cost) => cost.kind === "lost_card");
  const highFees = costs.filter((cost) => cost.kind === "high_fees");
  return (
    <section className="card perf-notes">
      <div className="lbl">Avoidable costs, all time</div>
      <div className="perf-note">
        {lost.length} lost {lost.length === 1 ? "card" : "cards"} that cost us {money(sumOf(lost), true)}.{" "}
        {highFees.length} {highFees.length === 1 ? "sale" : "sales"} where fees and shipping took more than half the
        price, {money(sumOf(highFees), true)} in all.
      </div>
      <div className="perf-scroll" tabIndex={0} role="region" aria-label="Avoidable costs">
        {costs.length + notes.length === 0 ? <div className="perf-empty">Nothing on record.</div> : null}
        {notes.map((note) => (
          <Note key={note.id} note={note} changed={changed} />
        ))}
        {costs.map((cost) => (
          <div key={`${cost.kind} ${cost.card_id}`} className="perf-listed">
            <span className="perf-sale-card">
              <b>{cost.description}</b>
              <span>{reason(cost)}</span>
            </span>
            <b>{money(cost.amount_cents, true)}</b>
          </div>
        ))}
      </div>
      <AddNote kind="cost" label="Add an avoidable cost" example="Bubble mailers we didn’t need" changed={changed} />
    </section>
  );
}

function Lessons({ notes, changed }: BoxProps) {
  return (
    <section className="card perf-notes">
      <div className="lbl">Lessons learned</div>
      {notes.map((note) => (
        <Note key={note.id} note={note} changed={changed} />
      ))}
      {MAILING_LESSONS.map((lesson) => (
        <div key={lesson.title} className="perf-listed">
          <span className="perf-sale-card">
            <b>{lesson.title}</b>
            <span>{lesson.why}</span>
          </span>
          <span className="chip">{lesson.from}</span>
        </div>
      ))}
      <AddNote kind="lesson" label="Add a lesson" example="What we do differently now" changed={changed} />
    </section>
  );
}

function Note({ note, changed }: { note: ExpenseNote; changed: () => void }) {
  const { busy, error, run } = useAction();
  return (
    <div className="perf-listed">
      <span className="perf-sale-card">
        <b>{note.text}</b>
        <Problem error={error} />
      </span>
      {note.amount_cents === null ? null : <b>{money(note.amount_cents, true)}</b>}
      <button
        className="btn2"
        disabled={busy}
        aria-label={`Remove ${note.text}`}
        onClick={() => run(() => deleteNote(note.id), changed)}
      >
        Remove
      </button>
    </div>
  );
}

interface AddNoteProps {
  kind: NoteKind;
  label: string;
  example: string;
  changed: () => void;
}

/** Only a cost has an amount, and it may be left empty. */
function AddNote({ kind, label, example, changed }: AddNoteProps) {
  const [text, setText] = useState("");
  const [amount, setAmount] = useState("");
  const { busy, error, run } = useAction();
  const cents = readTarget("sales", amount);
  const ready = text.trim() !== "" && cents !== undefined;
  const save = (event: FormEvent) => {
    event.preventDefault();
    run(
      () => addNote(kind, text, cents ?? null),
      () => {
        setText("");
        setAmount("");
        changed();
      },
    );
  };
  return (
    <form className="perf-add-note" onSubmit={save}>
      <input
        className="in"
        aria-label={label}
        placeholder={example}
        maxLength={300}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      {kind === "cost" ? (
        <input
          className="in amount"
          aria-label="What it cost"
          placeholder="$ (optional)"
          inputMode="decimal"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
      ) : null}
      <button className="btn2" disabled={!ready || busy}>
        {label}
      </button>
      <Problem error={error} />
    </form>
  );
}

const sumOf = (costs: AvoidableCost[]) => costs.reduce((sum, cost) => sum + cost.amount_cents, 0);

function reason(cost: AvoidableCost): string {
  const day = cost.on ? `${dayLabel(cost.on, true)} · ` : "";
  if (cost.price_cents === null) {
    if (!cost.note) return `${day}Lost, no reason noted`;
    return day + (/lost/i.test(cost.note) ? cost.note : `Lost: ${cost.note}`);
  }
  return `${day}Fees and shipping on a ${money(cost.price_cents, true)} sale`;
}

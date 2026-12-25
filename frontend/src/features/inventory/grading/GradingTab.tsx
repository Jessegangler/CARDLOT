// Inventory › At grader: every submission still out, how long it has been gone and when it is due back. Cards are taken
// in here, one or all at once, with their grade and cert number. No money moves on this page.

import { useState, type FormEvent } from "react";
import type { ViewProps } from "../../../app/types";
import { can } from "../../../lib/whoIsIn";
import { useAction, useLoad } from "../../bookkeeping/useLoad";
import { dayLabel, todayLocal } from "../../performance/dateRange";
import { cardLink, useCardSaved } from "../cards/cardLink";
import "../inventory.css";
import { formatCents } from "../purchase/purchaseLogic";
import "./grading.css";
import {
  changeDetails,
  fillInDetails,
  loadAtGrader,
  markReceived,
  type CardsWithoutDetails,
  type SentCard,
  type Submission,
  type SubmissionDetails,
} from "./gradingApi";
import { GRADERS, countDays, daysBetween, dueNote, graderIn } from "./gradingLogic";

const countCards = (count: number) => `${count} card${count === 1 ? "" : "s"}`;

export function GradingTab({ v }: ViewProps) {
  const page = useLoad(loadAtGrader, String(v.cardsAdded));
  useCardSaved(page.reload);
  const today = todayLocal();
  const { submissions, without_details: withoutDetails } = page.data ?? { submissions: [], without_details: [] };
  const out = [...submissions, ...withoutDetails].reduce((sum, { cards }) => sum + cards.length, 0);
  const late = submissions.filter(({ expected_return: due }) => dueNote(due, today).look === "late").length;
  return (
    <>
      <div className="sales-tab-head">
        <div>
          <h1 className="h2">At grader</h1>
          {page.data ? (
            <div className="grading-intro">
              {out ? `${countCards(out)} out` : "Nothing is at a grader right now."}
              {late ? <b> · {late} late</b> : null}
            </div>
          ) : null}
        </div>
        <button className="btn" hidden={!can("buy")} onClick={v.openGrading}>
          Send cards for grading
        </button>
      </div>
      {page.error ? (
        <div role="alert" className="purchase-error">
          {page.error}
        </div>
      ) : null}
      {page.loading && !page.data ? <div className="lbl">Loading…</div> : null}
      <div className="grading-list">
        {submissions.map((submission) => (
          <SubmissionCard key={submission.id} submission={submission} today={today} saved={v.inventoryChanged} />
        ))}
      </div>
      {withoutDetails.length ? (
        <section aria-label="No details yet">
          <h2 className="h2 grading-section">No details yet</h2>
          <p className="grading-intro">Sent before CARDLOT kept dates. Fill them in to see when they are due.</p>
          <div className="grading-list">
            {withoutDetails.map((group) => (
              <WithoutDetailsCard key={group.cards[0].id} group={group} today={today} saved={v.inventoryChanged} />
            ))}
          </div>
        </section>
      ) : null}
    </>
  );
}

type Saved = (message: string) => void;
type Doing = "details" | "receiving" | null;

function SubmissionCard({ submission, today, saved }: { submission: Submission; today: string; saved: Saved }) {
  const [doing, setDoing] = useState<Doing>(null);
  const { grader, sent_date: sent, expected_return: due, cards, returned } = submission;
  const note = dueNote(due, today);
  const added = cards.reduce((sum, card) => sum + (card.added_cents ?? 0), 0);
  return (
    <section className={`card grading-card grading-${note.look}`} aria-label={`${grader}, sent ${dayLabel(sent)}`}>
      <div className="grading-head">
        <span className="grading-slab">{grader}</span>
        <div className="grading-facts">
          <b>{countCards(cards.length)}</b>
          <span>
            Sent {dayLabel(sent)} · {countDays(daysBetween(sent, today))} out
            {due ? ` · expected ${dayLabel(due)}` : ""}
          </span>
          <span>
            {formatCents(added)} added to cost{returned ? ` · ${countCards(returned)} already back` : ""}
          </span>
        </div>
        <span className="grading-due">{note.text}</span>
      </div>
      {doing === "receiving" ? (
        <ReceiveForm cards={cards} today={today} saved={saved} close={() => setDoing(null)} />
      ) : (
        <CardList cards={cards} />
      )}
      {doing === "details" ? (
        <DetailsForm
          start={submission}
          save={(details) => changeDetails(submission.id, details)}
          saved={() => {
            setDoing(null);
            saved("Grading dates saved.");
          }}
          close={() => setDoing(null)}
        />
      ) : null}
      {doing ? null : (
        <div className="grading-buttons" hidden={!can("edit_cards")}>
          <button className="btn" onClick={() => setDoing("receiving")}>
            Mark received
          </button>
          <button className="btn2" onClick={() => setDoing("details")}>
            Change dates
          </button>
        </div>
      )}
    </section>
  );
}

function WithoutDetailsCard({ group, today, saved }: { group: CardsWithoutDetails; today: string; saved: Saved }) {
  const [doing, setDoing] = useState<Doing>(null);
  const { cards, entry } = group;
  return (
    <section className="card grading-card" aria-label={entry?.reference ?? "Cards at the grader"}>
      <div className="grading-facts">
        <b>{countCards(cards.length)}</b>
        {entry ? (
          <span>
            {entry.reference} · {dayLabel(entry.entry_date)}
          </span>
        ) : null}
      </div>
      {doing === "receiving" ? (
        <ReceiveForm cards={cards} today={today} saved={saved} close={() => setDoing(null)} />
      ) : (
        <CardList cards={cards} />
      )}
      {doing === "details" ? (
        <DetailsForm
          start={{
            grader: graderIn(entry?.reference ?? ""),
            sent_date: entry?.entry_date ?? today,
            expected_return: null,
          }}
          save={(details) =>
            fillInDetails(
              cards.map(({ id }) => id),
              details,
            )
          }
          saved={() => saved("Grading details saved.")}
          close={() => setDoing(null)}
        />
      ) : null}
      {doing ? null : (
        <div className="grading-buttons" hidden={!can("edit_cards")}>
          <button className="btn" onClick={() => setDoing("details")}>
            Fill in details
          </button>
          <button className="btn2" onClick={() => setDoing("receiving")}>
            Mark received
          </button>
        </div>
      )}
    </section>
  );
}

function CardList({ cards }: { cards: SentCard[] }) {
  return (
    <ul className="grading-cards">
      {cards.map((card) => (
        <li key={card.id}>
          <span {...cardLink({ id: card.id, title: card.description })}>
            {card.description} <span className="grading-serial">{card.serial}</span>
          </span>
          {card.added_cents === null ? null : <span>+{formatCents(card.added_cents)}</span>}
        </li>
      ))}
    </ul>
  );
}

interface DetailsFormProps {
  start: SubmissionDetails;
  save: (details: SubmissionDetails) => Promise<unknown>;
  saved: () => void;
  close: () => void;
}

function DetailsForm({ start, save, saved, close }: DetailsFormProps) {
  const [grader, setGrader] = useState(start.grader);
  const [sent, setSent] = useState(start.sent_date);
  const [due, setDue] = useState(start.expected_return ?? "");
  const { busy, error, run } = useAction();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(() => save({ grader, sent_date: sent, expected_return: due || null }), saved);
  };
  const graders = GRADERS.some((each) => each === grader) ? GRADERS : [grader, ...GRADERS];
  return (
    <form className="grading-form" onSubmit={submit}>
      <div className="purchase-grid">
        <label>
          <span className="lbl">Grader</span>
          <select className="in" value={grader} onChange={(e) => setGrader(e.target.value)}>
            {graders.map((each) => (
              <option key={each}>{each}</option>
            ))}
          </select>
        </label>
        <label>
          <span className="lbl">Date sent</span>
          <input className="in" type="date" required value={sent} onChange={(e) => setSent(e.target.value)} />
        </label>
        <label>
          <span className="lbl">Expected back</span>
          <input className="in" type="date" min={sent} value={due} onChange={(e) => setDue(e.target.value)} />
        </label>
      </div>
      <FormEnd error={error} busy={busy} save="Save" close={close} />
    </form>
  );
}

interface ReceiveFormProps {
  cards: SentCard[];
  today: string;
  saved: Saved;
  close: () => void;
}

/** Every card starts ticked, so a whole submission is one click; untick the ones that aren't back. */
function ReceiveForm({ cards, today, saved, close }: ReceiveFormProps) {
  const [rows, setRows] = useState(cards.map(({ id }) => ({ card_id: id, back: true, grade: "", cert_number: "" })));
  const [day, setDay] = useState(today);
  const { busy, error, run } = useAction();
  const back = rows.filter((row) => row.back);
  const change = (index: number, changed: Partial<(typeof rows)[number]>) =>
    setRows(rows.map((row, i) => (i === index ? { ...row, ...changed } : row)));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const returned = back.map(({ card_id, grade, cert_number }) => ({ card_id, grade, cert_number }));
    void run(
      () => markReceived(returned, day),
      () => {
        close();
        saved(`${countCards(back.length)} back from the grader and on Hold.`);
      },
    );
  };
  return (
    <form className="grading-form" onSubmit={submit}>
      {cards.map((card, index) => (
        <div key={card.id} className="grading-back">
          <label className="grading-back-card">
            <input
              type="checkbox"
              checked={rows[index].back}
              onChange={(e) => change(index, { back: e.target.checked })}
            />
            <span {...cardLink({ id: card.id, title: card.description })}>
              {card.description} <span className="grading-serial">{card.serial}</span>
            </span>
          </label>
          <input
            className="in"
            aria-label={`${card.serial} grade`}
            placeholder="Grade"
            maxLength={10}
            disabled={!rows[index].back}
            value={rows[index].grade}
            onChange={(e) => change(index, { grade: e.target.value })}
          />
          <input
            className="in"
            aria-label={`${card.serial} cert number`}
            placeholder="Cert number"
            maxLength={30}
            disabled={!rows[index].back}
            value={rows[index].cert_number}
            onChange={(e) => change(index, { cert_number: e.target.value })}
          />
        </div>
      ))}
      <label className="grading-day">
        <span className="lbl">Date back</span>
        <input className="in" type="date" required value={day} onChange={(e) => setDay(e.target.value)} />
      </label>
      <FormEnd
        error={error}
        busy={busy || back.length === 0}
        save={`Put ${countCards(back.length)} back on Hold`}
        close={close}
      />
    </form>
  );
}

function FormEnd({ error, busy, save, close }: { error: string; busy: boolean; save: string; close: () => void }) {
  return (
    <>
      {error ? (
        <div role="alert" className="purchase-error">
          {error}
        </div>
      ) : null}
      <div className="grading-buttons">
        <button className="btn" type="submit" disabled={busy}>
          {save}
        </button>
        <button className="btn2" type="button" onClick={close}>
          Cancel
        </button>
      </div>
    </>
  );
}

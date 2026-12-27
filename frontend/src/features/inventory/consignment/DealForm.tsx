// A new consignment: who it is with, the fee, and the cards. Someone else's cards are typed in, ours are picked.
// Also changes the fee, the end date and the notes of one that is running.

import { useState, type FormEvent } from "react";
import { useAction } from "../../bookkeeping/useLoad";
import { cardLink } from "../cards/cardLink";
import { CardPicker } from "../cards/CardPicker";
import { LiveOnEbayWarning } from "../cards/LiveOnEbayWarning";
import { parseDollarsToCents } from "../purchase/purchaseLogic";
import { TitleBox } from "../suggest/FormBoxes";
import {
  changeTerms,
  handOver,
  takeIn,
  type Changed,
  type Consignment,
  type Direction,
  type Terms,
} from "./consignmentApi";
import {
  countCards,
  knowsFee,
  newPileOf,
  readFee,
  withEbayNote,
  type FeeKind,
  type PileBoxes,
} from "./consignmentLogic";
import { FormEnd } from "./FormEnd";
import { NewPileRows } from "./TheirPiles";

interface TermsBoxes {
  reach: string;
  due: string;
  feeKind: FeeKind;
  fee: string;
  notes: string;
}

function startingTerms(deal?: Consignment): TermsBoxes {
  const amount = deal?.fee_per_card_cents ?? null;
  const percent = String((deal?.fee_basis_points ?? 2000) / 100);
  return {
    reach: deal?.reach ?? "",
    due: deal?.due_date ?? "",
    feeKind: amount === null ? "percent" : "amount",
    fee: amount === null ? percent : (amount / 100).toFixed(2),
    notes: deal?.notes ?? "",
  };
}

/** Null when the fee isn't one. Without `sendFee` the server keeps the fee there is. */
function termsOf(boxes: TermsBoxes, sendFee = true): Terms | null {
  const fee = sendFee ? readFee(boxes.feeKind, boxes.fee) : {};
  return fee && { ...fee, reach: boxes.reach, due_date: boxes.due || null, notes: boxes.notes };
}

interface TermsFieldsProps {
  /** False when changing a deal whose fee this person may not see (#582). */
  askFee?: boolean;
  direction: Direction;
  boxes: TermsBoxes;
  change: (boxes: TermsBoxes) => void;
  start: string;
}

function TermsFields({ askFee = true, direction, boxes, change, start }: TermsFieldsProps) {
  const set = (changed: Partial<TermsBoxes>) => change({ ...boxes, ...changed });
  return (
    <>
      <label>
        <span className="lbl">How to reach them</span>
        <input
          className="in"
          maxLength={160}
          value={boxes.reach}
          onChange={(e) => set({ reach: e.target.value })}
          placeholder="Phone, email or handle"
        />
      </label>
      <label hidden={!askFee}>
        <span className="lbl">{direction === "in" ? "We keep" : "They keep"} *</span>
        <span className="consign-fee">
          <input
            className="in"
            aria-label="Fee"
            inputMode="decimal"
            value={boxes.fee}
            onChange={(e) => set({ fee: e.target.value })}
          />
          <select
            className="in"
            aria-label="Kind of fee"
            value={boxes.feeKind}
            onChange={(e) => set({ feeKind: e.target.value as FeeKind })}
          >
            <option value="percent">% of price</option>
            <option value="amount">$ per card</option>
          </select>
        </span>
      </label>
      <label>
        <span className="lbl">Ends on</span>
        <input
          className="in"
          type="date"
          min={start}
          value={boxes.due}
          onChange={(e) => set({ due: e.target.value })}
        />
      </label>
      <label>
        <span className="lbl">Notes</span>
        <input className="in" maxLength={500} value={boxes.notes} onChange={(e) => set({ notes: e.target.value })} />
      </label>
    </>
  );
}

/** A line of the list: a card of ours has an id, one of theirs is only a title until it is saved. */
interface Line {
  key: string;
  cardId: number | null;
  serial: string;
  description: string;
  lowest: string;
}

const NO_PILE = "Give each pile a name and a number of cards. An asking price is a dollar amount above $0.";
const NO_FEE = "Type the fee: a percentage from 0 to 100, or an amount per card.";
interface NewDealFormProps {
  direction: Direction;
  today: string;
  saved: (message: string) => void;
  close: () => void;
}

export function NewDealForm({ direction, today, saved, close }: NewDealFormProps) {
  const [name, setName] = useState("");
  const [start, setStart] = useState(today);
  const [boxes, setBoxes] = useState(startingTerms);
  const [title, setTitle] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [piles, setPiles] = useState<PileBoxes[]>([]);
  const { busy, error, run } = useAction();
  const isIn = direction === "in";
  const terms = termsOf(boxes);
  const newPiles = piles.flatMap((pile) => newPileOf(pile) ?? []);
  const total = lines.length + newPiles.reduce((sum, pile) => sum + pile.cards, 0);
  const badPrice = lines.some((line) => parseDollarsToCents(line.lowest) === null);

  const addTyped = () => {
    if (!title.trim()) return;
    const line = { key: crypto.randomUUID(), cardId: null, serial: "", description: title.trim(), lowest: "" };
    setLines([...lines, line]);
    setTitle("");
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!terms) return;
    const deal = { ...terms, name, start_date: start };
    const lowest = (line: Line) => parseDollarsToCents(line.lowest) || null;
    let result: Changed;
    void run(
      async () => {
        result = isIn
          ? await takeIn(
              deal,
              lines.map((line) => ({ description: line.description, lowest_price_cents: lowest(line) })),
              newPiles,
            )
          : await handOver(
              deal,
              lines.map((line) => ({ card_id: line.cardId ?? 0, lowest_price_cents: lowest(line) })),
            );
      },
      () => {
        const what = isIn ? "taken in for" : "handed over to";
        saved(withEbayNote(`${countCards(total)} ${what} ${name.trim()}.`, result.maybe_on_ebay));
      },
    );
  };
  const problem = !terms
    ? NO_FEE
    : badPrice
      ? "A lowest price is not a dollar amount."
      : newPiles.length < piles.length
        ? NO_PILE
        : "";

  return (
    <form
      className="card consign-form"
      onSubmit={submit}
      aria-label={isIn ? "Take in someone's cards" : "Hand over our cards"}
    >
      <h2 className="h2">{isIn ? "Take in someone's cards" : "Hand over our cards"}</h2>
      <div className="purchase-grid">
        <label>
          <span className="lbl">{isIn ? "Whose cards *" : "Who sells them *"}</span>
          <input className="in" required maxLength={160} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          <span className="lbl">Date *</span>
          <input className="in" type="date" required value={start} onChange={(e) => setStart(e.target.value)} />
        </label>
        <TermsFields direction={direction} boxes={boxes} change={setBoxes} start={start} />
      </div>
      {isIn ? (
        <div className="consign-add">
          <TitleBox
            label="Their cards *"
            value={title}
            onChange={setTitle}
            onEnter={addTyped}
            maxLength={255}
            placeholder="Card title"
          />
          <button className="btn2" type="button" disabled={!title.trim()} onClick={addTyped}>
            Add card
          </button>
        </div>
      ) : (
        <CardPicker
          label="Cards to hand over *"
          ownOnly
          picked={lines.map((line) => line.cardId ?? 0)}
          onPick={({ id, serial, description }) =>
            setLines([...lines, { key: String(id), cardId: id, serial, description, lowest: "" }])
          }
        />
      )}
      {lines.map((line) => (
        <div key={line.key} className="consign-line">
          <span {...(line.cardId === null ? {} : cardLink({ id: line.cardId, title: line.description }))}>
            {line.description} <small>{line.serial}</small>
          </span>
          <input
            className="in"
            aria-label={`Lowest price for ${line.description}`}
            placeholder="Lowest price"
            inputMode="decimal"
            value={line.lowest}
            onChange={(e) =>
              setLines(lines.map((each) => (each.key === line.key ? { ...each, lowest: e.target.value } : each)))
            }
          />
          <button
            className="btn2"
            type="button"
            aria-label={`Remove ${line.description}`}
            onClick={() => setLines(lines.filter((each) => each.key !== line.key))}
          >
            ✕
          </button>
        </div>
      ))}
      {isIn ? <NewPileRows piles={piles} change={setPiles} /> : null}
      <LiveOnEbayWarning cardIds={lines.flatMap((line) => line.cardId ?? [])} />
      <p className="consign-note">
        {isIn
          ? "They get a serial number like ours, but never count as our stock. Add photos and details on the card itself."
          : "They stay in our inventory at cost, and nobody here can sell them until they are back."}
      </p>
      <FormEnd
        error={problem || error}
        busy={busy || Boolean(problem) || !total || !name.trim()}
        save={isIn ? `Take in ${countCards(total)}` : `Hand over ${countCards(lines.length)}`}
        close={close}
      />
    </form>
  );
}

interface TermsFormProps {
  deal: Consignment;
  saved: (message: string) => void;
  close: () => void;
}

export function TermsForm({ deal, saved, close }: TermsFormProps) {
  const [boxes, setBoxes] = useState(() => startingTerms(deal));
  const { busy, error, run } = useAction();
  const askFee = knowsFee(deal);
  const terms = termsOf(boxes, askFee);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (terms)
      void run(
        () => changeTerms(deal.id, terms),
        () => saved(askFee ? "Saved. A new fee counts for what sells from now on." : "Saved."),
      );
  };
  return (
    <form className="consign-form" onSubmit={submit} aria-label="Change the deal">
      <div className="purchase-grid">
        <TermsFields
          askFee={askFee}
          direction={deal.direction}
          boxes={boxes}
          change={setBoxes}
          start={deal.start_date}
        />
      </div>
      <FormEnd error={terms ? error : NO_FEE} busy={busy || !terms} save="Save" close={close} />
    </form>
  );
}

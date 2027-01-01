// Inventory › Consignment (#294), both ways: cards we sell for someone else, and cards of ours that someone else sells.
// One box per person, with what is still owed, their cards, and settling up.

import { useState } from "react";
import type { ViewProps } from "../../../app/types";
import { can } from "../../../lib/whoIsIn";
import { useAction, useLoad } from "../../bookkeeping/useLoad";
import { dayLabel, todayLocal } from "../../performance/dateRange";
import { cardLink, useCardSaved } from "../cards/cardLink";
import { dueNote } from "../grading/gradingLogic";
import "../inventory.css";
import { formatCents } from "../purchase/purchaseLogic";
import "./consignment.css";
import {
  giveBack,
  loadConsignments,
  type Changed,
  type ConsignedCard,
  type Consignment,
  type Direction,
} from "./consignmentApi";
import {
  balanceLabel,
  doWePay,
  feeLabel,
  knowsFee,
  openCards,
  peopleOf,
  statementText,
  withEbayNote,
  type Person,
} from "./consignmentLogic";
import { loadBusiness, NO_NAME } from "../../settings/businessApi";
import { NewDealForm, TermsForm } from "./DealForm";
import { LostForm, PaymentForm, SoldForm } from "./MoneyForms";
import { TheirPileRow } from "./TheirPiles";

const SIDES: { direction: Direction; label: string; none: string }[] = [
  { direction: "in", label: "Cards we sell for others", none: "We aren't selling anyone else's cards." },
  { direction: "out", label: "Our cards with others", none: "Nobody is selling cards for us." },
];

export function ConsignmentTab({ v }: ViewProps) {
  const page = useLoad(loadConsignments, String(v.cardsAdded));
  useCardSaved(page.reload);
  const [direction, setDirection] = useState<Direction>("in");
  const [adding, setAdding] = useState<Direction | null>(null);
  const today = todayLocal();
  const saved = (message: string) => {
    setAdding(null);
    v.inventoryChanged(message);
  };
  const start = (side: Direction) => {
    setDirection(side);
    setAdding(side);
  };
  const people = page.data ? peopleOf(page.data, direction) : [];
  return (
    <>
      <div className="sales-tab-head">
        <h1 className="h2">Consignment</h1>
        <div className="consign-buttons" hidden={!can("edit_cards")}>
          <button className="btn" onClick={() => start("in")}>
            Take in someone&apos;s cards
          </button>
          <button className="btn" onClick={() => start("out")}>
            Hand over our cards
          </button>
        </div>
      </div>
      <div className="consign-buttons" role="group" aria-label="Which cards">
        {SIDES.map((side) => (
          <button
            key={side.direction}
            className={side.direction === direction ? "btn" : "btn2"}
            aria-pressed={side.direction === direction}
            onClick={() => {
              setDirection(side.direction);
              setAdding(null);
            }}
          >
            {side.label}
          </button>
        ))}
      </div>
      {adding ? (
        <NewDealForm key={adding} direction={adding} today={today} saved={saved} close={() => setAdding(null)} />
      ) : null}
      {page.error ? (
        <div role="alert" className="purchase-error">
          {page.error}
        </div>
      ) : null}
      {page.loading && !page.data ? <div className="lbl">Loading…</div> : null}
      {page.data && !people.length && !adding ? (
        <div className="card">{SIDES.find((side) => side.direction === direction)?.none}</div>
      ) : null}
      {people.map((person) => (
        <PersonCard
          key={`${direction}-${person.contact_id}`}
          person={person}
          direction={direction}
          today={today}
          postNow={v.canPost}
          saved={saved}
        />
      ))}
    </>
  );
}

interface SharedProps {
  today: string;
  postNow: boolean;
  saved: (message: string) => void;
}

function PersonCard({ person, direction, ...shared }: SharedProps & { person: Person; direction: Direction }) {
  const [paying, setPaying] = useState(false);
  const [copied, setCopied] = useState("");
  const seller = useLoad(loadBusiness).data?.display_name || NO_NAME;
  const copy = () =>
    navigator.clipboard.writeText(statementText(person, shared.today, seller)).then(
      () => setCopied("Copied. Paste it in a message."),
      () => setCopied("Your browser didn't allow copying."),
    );
  return (
    <section className="card consign-person" aria-label={person.name}>
      <div className="consign-head">
        <div>
          <h2 className="h2">{person.name}</h2>
          <span className="consign-note">{person.reach || "No phone, email or handle saved"}</span>
        </div>
        <strong className={person.openCents ? "consign-owed" : "consign-note"}>
          {balanceLabel(direction, person.openCents)}
        </strong>
        <div className="consign-buttons">
          {person.openCents && !paying ? (
            <button className="btn" hidden={!can("buy")} onClick={() => setPaying(true)}>
              {doWePay(direction, person.openCents) ? "We paid them" : "They paid us"}
            </button>
          ) : null}
          {direction === "in" && person.openCents !== null ? (
            <button className="btn2" onClick={() => void copy()}>
              Copy statement
            </button>
          ) : null}
        </div>
      </div>
      {copied ? (
        <div role="status" className="consign-note">
          {copied}
        </div>
      ) : null}
      {paying ? (
        <PaymentForm
          person={person}
          direction={direction}
          {...shared}
          saved={(message) => {
            setPaying(false);
            shared.saved(message);
          }}
          close={() => setPaying(false)}
        />
      ) : null}
      {person.consignments.map((deal) => (
        <Deal key={deal.id} deal={deal} {...shared} />
      ))}
    </section>
  );
}

/** What is being filled in: the deal itself, or something about one card. */
type Doing = { what: "terms" } | { what: "sold" | "lost"; card: ConsignedCard } | null;

function Deal({ deal, today, postNow, saved }: SharedProps & { deal: Consignment }) {
  const [doing, setDoing] = useState<Doing>(null);
  const [ticked, setTicked] = useState<number[]>([]);
  const back = useAction();
  const isIn = deal.direction === "in";
  const open = openCards([deal]);
  const done = (message: string) => {
    setDoing(null);
    setTicked([]);
    saved(message);
  };
  const form = { today, postNow, saved: done, close: () => setDoing(null) };
  const returnTicked = () => {
    let result: Changed;
    const cards = `${ticked.length} card${ticked.length === 1 ? "" : "s"}`;
    void back.run(
      async () => {
        result = await giveBack(deal.id, ticked, today);
      },
      () =>
        done(
          withEbayNote(
            isIn ? `${cards} given back to ${deal.name}.` : `${cards} back from ${deal.name} and on Hold.`,
            result.maybe_on_ebay,
          ),
        ),
    );
  };
  return (
    <div className="consign-deal">
      <div className="consign-deal-head">
        <span>
          Since {dayLabel(deal.start_date)}
          {knowsFee(deal) ? ` · ${isIn ? "we keep" : "they keep"} ${feeLabel(deal)}` : ""} · {open} still to sell
        </span>
        {open && deal.due_date ? (
          <b className={`consign-${dueNote(deal.due_date, today).look}`}>{dueNote(deal.due_date, today).text}</b>
        ) : null}
        <button className="btn2" hidden={!can("edit_cards")} onClick={() => setDoing({ what: "terms" })}>
          Change the deal
        </button>
      </div>
      {deal.notes ? <p className="consign-note">{deal.notes}</p> : null}
      <ul className="consign-cards">
        {deal.cards.map((card) => (
          <li key={card.card_id}>
            <label>
              {card.state === "open" ? (
                <input
                  type="checkbox"
                  hidden={!can("edit_cards")}
                  aria-label={`Select ${card.serial}`}
                  checked={ticked.includes(card.card_id)}
                  onChange={(e) =>
                    setTicked(e.target.checked ? [...ticked, card.card_id] : ticked.filter((id) => id !== card.card_id))
                  }
                />
              ) : null}
              <span {...cardLink({ id: card.card_id, title: card.description })}>
                {card.description} <small>{card.serial}</small>
              </span>
            </label>
            <CardState card={card} isIn={isIn} />
            {card.state === "open" ? (
              <button
                className="btn2"
                hidden={!can(isIn ? "bulk_change" : "sell")}
                onClick={() => setDoing({ what: isIn ? "lost" : "sold", card })}
              >
                {isIn ? "Lost or damaged" : "They sold it"}
              </button>
            ) : null}
          </li>
        ))}
      </ul>
      {(deal.piles ?? []).map((pile) => (
        <TheirPileRow key={pile.id} pile={pile} owner={deal.name} today={today} postNow={postNow} saved={done} />
      ))}
      {ticked.length ? (
        <button className="btn consign-back" disabled={back.busy} onClick={returnTicked}>
          {isIn ? `Give ${ticked.length} back` : `${ticked.length} came back`}
        </button>
      ) : null}
      {back.error ? (
        <div role="alert" className="purchase-error">
          {back.error}
        </div>
      ) : null}
      {doing?.what === "terms" ? <TermsForm deal={deal} saved={done} close={form.close} /> : null}
      {doing?.what === "sold" ? <SoldForm key={doing.card.card_id} deal={deal} card={doing.card} {...form} /> : null}
      {doing?.what === "lost" ? <LostForm key={doing.card.card_id} deal={deal} card={doing.card} {...form} /> : null}
    </div>
  );
}

function CardState({ card, isIn }: { card: ConsignedCard; isIn: boolean }) {
  if (card.sold.some((sale) => sale.price_cents !== undefined)) {
    const price = card.sold.reduce((sum, sale) => sum + (sale.price_cents ?? 0), 0);
    const owner = card.sold.reduce((sum, sale) => sum + (sale.owner_cents ?? 0), 0);
    return (
      <span>
        Sold for {formatCents(price)}, {isIn ? "theirs" : "ours"} {formatCents(owner)}
      </span>
    );
  }
  const lowest = card.lowest_price_cents === null ? "" : `Lowest ${formatCents(card.lowest_price_cents)}`;
  const words = {
    open: lowest || "No lowest price",
    sold: "Sold",
    waiting: "Sold on Whatnot, waiting for the payout",
    back: isIn ? "Given back" : "Back with us",
    lost: card.lost_owed_cents ? `Lost, we owe ${formatCents(card.lost_owed_cents)}` : "Lost",
  };
  return <span>{words[card.state]}</span>;
}

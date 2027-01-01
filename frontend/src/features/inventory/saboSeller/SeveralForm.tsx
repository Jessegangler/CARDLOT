// One eBay listing with several different cards: a lot, which one buyer gets whole, or "pick your card", where each card
// has its own price. Opens above Sabo's cards, and lists with its own button.

import { useState } from "react";
import { useAction } from "../../bookkeeping/useLoad";
import type { CardRow } from "../cards/cardsApi";
import { formatCents, parseDollarsToCents } from "../purchase/purchaseLogic";
import { HowToSell } from "./HowToSell";
import { listChoices, listLot, type Condition, type NewListing } from "./saboSellerApi";
import { CONDITIONS, LOWEST_EBAY_PRICE_CENTS, severalBlock } from "./saboSellerLogic";
import { isAuction, listingTerms, startingWay, wayBlock } from "./sellingWay";

interface SeveralFormProps {
  cards: CardRow[];
  /** "" , or why nothing can be listed now. */
  notReady: string;
  onClose: () => void;
}

export function SeveralForm({ cards: all, notReady, onClose }: SeveralFormProps) {
  const cards = all.filter((card) => card.group_count === 1);
  const [kind, setKind] = useState<"lot" | "choices">("lot");
  const [picked, setPicked] = useState<number[]>([]);
  const [title, setTitle] = useState("");
  const [lotPrice, setLotPrice] = useState("");
  const [prices, setPrices] = useState<Record<number, string>>({});
  const [condition, setCondition] = useState<Condition>(CONDITIONS[0].value);
  const [way, setWay] = useState(startingWay(undefined));
  const [listing, setListing] = useState<NewListing | null>(null);
  const { busy, error, run } = useAction();

  const isLot = kind === "lot";
  // In the order shown, which is the order buyers see.
  const chosen = cards.filter((card) => picked.includes(card.id));
  const askedFor = (card: CardRow) =>
    prices[card.id] ?? (card.listed_price_cents === null ? "" : (card.listed_price_cents / 100).toFixed(2));
  const auction = isLot && isAuction(way);
  const priceCents = parseDollarsToCents(lotPrice);
  const block =
    notReady ||
    severalBlock(kind, chosen.length, title, isLot ? [lotPrice] : chosen.map(askedFor)) ||
    (isLot ? wayBlock(way, priceCents) : "");

  if (listing) {
    return (
      <section className="card saboSeller-several">
        <p className="saboSeller-done">
          ✓ {listing.is_test ? "Test listing made on eBay's pretend site" : "Listed on eBay"}: {chosen.length} cards,{" "}
          {isLot ? "" : "from "}
          {formatCents(listing.price_cents)}.{" "}
          <a href={listing.url} target="_blank" rel="noreferrer">
            See it ↗
          </a>
        </p>
        <button className="btn2" onClick={onClose}>
          Done
        </button>
      </section>
    );
  }

  const list = () =>
    run(async () =>
      setListing(
        isLot
          ? await listLot(picked, title, priceCents ?? 0, listingTerms(way))
          : await listChoices(
              chosen.map((card) => ({ card_id: card.id, price_cents: parseDollarsToCents(askedFor(card)) ?? 0 })),
              title,
              condition,
              listingTerms({ ...way, sellAs: "fixed_price", takesOffers: false }).starts_at,
            ),
      ),
    );

  return (
    <section className="card saboSeller-several" aria-label="Several cards in one listing">
      <label>
        <span className="lbl">How do you want to sell them?</span>
        <select className="in" value={kind} onChange={(event) => setKind(event.target.value as typeof kind)}>
          <option value="lot">A lot: one buyer gets them all</option>
          <option value="choices">Pick your card: each has its own price</option>
        </select>
      </label>
      <label>
        <span className="lbl">Title of the listing</span>
        <input className="in" maxLength={80} value={title} onChange={(event) => setTitle(event.target.value)} />
      </label>
      <ul className="saboSeller-several-cards">
        {cards.map((card) => (
          <li key={card.id}>
            <label className="saboSeller-tick">
              <input
                type="checkbox"
                checked={picked.includes(card.id)}
                onChange={(event) =>
                  setPicked((ids) => [
                    ...ids.filter((id) => id !== card.id),
                    ...(event.target.checked ? [card.id] : []),
                  ])
                }
              />
              <span className="card-table-serial">{card.serial}</span> {card.description}
            </label>
            {!isLot && picked.includes(card.id) ? (
              <input
                className="in"
                inputMode="decimal"
                placeholder="Price"
                aria-label={`Price of ${card.serial} in the listing`}
                value={askedFor(card)}
                onChange={(event) => setPrices({ ...prices, [card.id]: event.target.value })}
              />
            ) : null}
          </li>
        ))}
      </ul>
      <div className="saboSeller-listing">
        {isLot ? (
          <>
            <HowToSell
              serial="the lot"
              way={way}
              groupCount={1}
              usual={null}
              change={(changes) => setWay({ ...way, ...changes })}
            />
            <label>
              <span className="lbl">{auction ? "Starting price" : "Price for all of them"}</span>
              <input
                className="in"
                inputMode="decimal"
                value={lotPrice}
                onChange={(event) => setLotPrice(event.target.value)}
              />
            </label>
          </>
        ) : (
          <>
            <label>
              <span className="lbl">Condition of all of them</span>
              <select
                className="in"
                value={condition}
                onChange={(event) => setCondition(event.target.value as Condition)}
              >
                {CONDITIONS.map((each) => (
                  <option key={each.value} value={each.value}>
                    {each.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span className="lbl">When it starts</span>
              <input
                className="in"
                type="datetime-local"
                value={way.startsAt}
                onChange={(event) => setWay({ ...way, startsAt: event.target.value })}
              />
            </label>
            <div className="saboSeller-block">
              eBay wants one condition for the whole listing, so choose the lowest one. Graded cards, offers and
              auctions can&apos;t be in it. Each price is {formatCents(LOWEST_EBAY_PRICE_CENTS)} or more.
            </div>
          </>
        )}
        <div>
          <button className="btn" disabled={busy || block !== ""} onClick={list}>
            {busy ? "Listing…" : `List these ${chosen.length} cards together`}
          </button>{" "}
          <button className="btn2" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          {block ? <div className="saboSeller-block">{block}</div> : null}
        </div>
      </div>
      <p className="saboSeller-block">
        {isLot
          ? "When one of them sells somewhere else, the whole lot has to come off eBay. The others go back on Hold."
          : "When one of them sells somewhere else, only that card is taken out of the listing."}
      </p>
      {error ? (
        <div role="alert" className="purchase-error">
          {error}
        </div>
      ) : null}
    </section>
  );
}

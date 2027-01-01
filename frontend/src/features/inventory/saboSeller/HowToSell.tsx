// "How do you want to sell it?" on the listing form: a fixed price with or without offers, or an auction, now or from a
// time the person picks. Never suggests an amount: eBay's rules don't allow that.

import type { UsualWay } from "./saboSellerApi";
import { AUCTION_DAYS, differsFromUsual, isAuction, type SellingWay } from "./sellingWay";

interface HowToSellProps {
  serial: string;
  way: SellingWay;
  /** How many of the same card are here. */
  groupCount: number;
  /** Null when the form never starts this way again, as for a lot. */
  usual: UsualWay | undefined | null;
  change: (changes: Partial<SellingWay>) => void;
}

export function HowToSell({ serial, way, groupCount, usual, change }: HowToSellProps) {
  const auction = isAuction(way);
  const money = (label: string, value: string, set: (typed: string) => void) => (
    <label>
      <span className="lbl">{label}</span>
      <input
        className="in"
        inputMode="decimal"
        placeholder="None"
        aria-label={`${label} for ${serial}`}
        value={value}
        onChange={(event) => set(event.target.value)}
      />
    </label>
  );
  return (
    <>
      <label>
        <span className="lbl">How do you want to sell it?</span>
        <select
          className="in"
          value={way.sellAs}
          onChange={(event) => change({ sellAs: event.target.value as SellingWay["sellAs"] })}
        >
          <option value="fixed_price">Fixed price</option>
          <option value="auction">Auction</option>
        </select>
      </label>
      {auction ? (
        <>
          <label>
            <span className="lbl">How long</span>
            <select className="in" value={way.days} onChange={(event) => change({ days: Number(event.target.value) })}>
              {AUCTION_DAYS.map((days) => (
                <option key={days} value={days}>
                  {days} {days === 1 ? "day" : "days"}
                </option>
              ))}
            </select>
          </label>
          {money("Reserve", way.reserve, (reserve) => change({ reserve }))}
          {money("Buy It Now", way.buyNow, (buyNow) => change({ buyNow }))}
        </>
      ) : (
        <>
          {groupCount > 1 ? (
            <label>
              <span className="lbl">How many of the {groupCount}</span>
              <input
                className="in"
                inputMode="numeric"
                aria-label={`How many to list of ${serial}`}
                value={way.quantity}
                onChange={(event) => change({ quantity: event.target.value })}
              />
            </label>
          ) : null}
          <label className="saboSeller-tick">
            <input
              type="checkbox"
              checked={way.takesOffers}
              onChange={(event) => change({ takesOffers: event.target.checked })}
            />
            Accept offers
          </label>
          {way.takesOffers ? money("Lowest offer", way.lowestOffer, (lowestOffer) => change({ lowestOffer })) : null}
        </>
      )}
      <label>
        <span className="lbl">When it starts</span>
        <input
          className="in"
          type="datetime-local"
          aria-label={`Start of the listing for ${serial}`}
          value={way.startsAt}
          onChange={(event) => change({ startsAt: event.target.value })}
        />
      </label>
      {usual !== null && differsFromUsual(way, usual) ? (
        <label className="saboSeller-tick">
          <input
            type="checkbox"
            checked={way.isUsual}
            onChange={(event) => change({ isUsual: event.target.checked })}
          />
          Start with this every time
        </label>
      ) : null}
      <div className="saboSeller-block">
        {way.startsAt ? "" : "It starts right away when you leave the time empty. "}
        {auction && groupCount > 1 ? "An auction sells one of them. " : ""}
        {auction ? auctionNotes(way) : null}
      </div>
    </>
  );
}

function auctionNotes(way: SellingWay): string {
  return [
    "Once someone bids, the auction runs to its end.",
    "If nobody wins it, eBay may keep it up at a fixed price, and CARDLOT tells you.",
    way.reserve.trim() ? "eBay charges extra for a reserve, also when it doesn't sell." : "",
    way.days <= 3 ? "eBay may charge extra for an auction this short." : "",
  ]
    .filter(Boolean)
    .join(" ");
}

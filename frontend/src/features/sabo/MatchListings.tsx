/**
 * Matches the listings already on eBay to our cards (#474). It reads eBay only when a person clicks. A Custom Label with
 * a card's serial is matched by itself; for the rest a person ticks the card, several at once, and saves.
 */

import { useEffect, useState, type ReactNode } from "react";
import { can } from "../../lib/whoIsIn";
import { useAction, useLoad } from "../bookkeeping/useLoad";
import { cardLink } from "../inventory/cards/cardLink";
import { CardPicker } from "../inventory/cards/CardPicker";
import { loadEbayStatus } from "../inventory/saboSeller/saboSellerApi";
import {
  confirmMatches,
  matchListings,
  skipListing,
  type CardFound,
  type Matches,
  type OpenListing,
} from "./matchListingsApi";

const ROWS_PER_STEP = 25;
/** eBay's rules allow showing a listing for 6 hours after it was read. After one, a person should look again anyway. */
const SHOWN_FOR_MS = 60 * 60 * 1000;
const CHECK_EVERY_MS = 60 * 1000;

type Picks = Record<string, CardFound>;

export function MatchListings() {
  const status = useLoad(loadEbayStatus);
  const [found, setFound] = useState<Matches | null>(null);
  /** When eBay was asked for what is shown. Skipping doesn't ask eBay, so it leaves this alone. */
  const [readAt, setReadAt] = useState(0);
  const [picks, setPicks] = useState<Picks>({});
  const { busy, error, run } = useAction();

  useEffect(() => {
    if (!readAt) return;
    // By the clock, and again when the page is looked at: a timer stands still while the computer sleeps.
    const hideWhenOld = () => {
      if (Date.now() - readAt < SHOWN_FOR_MS) return;
      setFound(null);
      setPicks({});
      setReadAt(0);
    };
    const timer = setInterval(hideWhenOld, CHECK_EVERY_MS);
    window.addEventListener("focus", hideWhenOld);
    document.addEventListener("visibilitychange", hideWhenOld);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", hideWhenOld);
      document.removeEventListener("visibilitychange", hideWhenOld);
    };
  }, [readAt]);

  const read = (ask: () => Promise<Matches>) =>
    run(async () => {
      const askedAt = Date.now();
      setFound(await ask());
      setReadAt(askedAt);
      setPicks({});
    });
  const pick = (itemId: string, card: CardFound | null) => {
    const others = Object.entries(picks).filter(([id]) => id !== itemId);
    setPicks({ ...Object.fromEntries(others), ...(card ? { [itemId]: card } : {}) });
  };
  const skip = (listing: OpenListing, skipped: boolean) =>
    run(async () => {
      await skipListing(listing.ebay_item_id, skipped);
      pick(listing.ebay_item_id, null);
      setFound((now) => now && moved(now, listing, skipped));
    });

  if (status.error) return <div className="sbWhat">{status.error}</div>;
  if (!status.data) return null;
  if (!status.data.connected)
    return <div className="sbWhat">Connect eBay first. Then you can match your listings.</div>;

  const count = Object.keys(picks).length;
  const rows = { picks, busy, onPick: pick };
  return (
    <div style={{ display: "grid", gap: "12px" }}>
      <div>
        <button className={found ? "btn2" : "btn"} disabled={busy} onClick={() => read(matchListings)}>
          {busy ? "One moment…" : found ? "Look again" : "Look at my eBay listings"}
        </button>
      </div>
      {error ? (
        <div role="alert" className="purchase-error">
          {error}
        </div>
      ) : null}
      {found ? (
        <>
          <div role="status">
            <b>
              You have {found.listings.toLocaleString("en-US")} {found.listings === 1 ? "listing" : "listings"} on eBay.
            </b>{" "}
            {found.matched.length.toLocaleString("en-US")} matched to a card. Nothing changes on eBay.
          </div>
          <OpenList
            title="Not sure: pick the card"
            listings={found.not_sure}
            {...rows}
            action={(listing) => ({ label: "Not one of our cards", run: () => skip(listing, true) })}
          />
          <OpenList
            title="On eBay, but not in CARDLOT"
            about="Pick the card if it is here under another title. If it isn't, add it in Inventory and look again, or skip it."
            listings={found.not_in_cardlot}
            {...rows}
            action={(listing) => ({ label: "Skip", run: () => skip(listing, true) })}
          />
          {count ? (
            <div>
              <button className="btn" disabled={busy} onClick={() => read(() => confirmMatches(picks))}>
                Save {count} {count === 1 ? "match" : "matches"}
              </button>
            </div>
          ) : null}
          <Group title="Marked Listed, but not on eBay" total={found.not_on_ebay.length}>
            {(shown) =>
              found.not_on_ebay.slice(0, shown).map((card) => (
                <li key={card.id}>
                  <CardName card={card} />
                </li>
              ))
            }
          </Group>
          <Group title="Matched" total={found.matched.length}>
            {(shown) =>
              found.matched.slice(0, shown).map((row) => (
                <li key={row.ebay_item_id}>
                  <ListingLink listing={row} /> is <CardName card={row.card} />
                  {row.is_new ? " (new)" : ""}
                  {row.can_change ? (
                    <OtherCard listing={row} label="Wrong card?" picked={picks[row.ebay_item_id]} {...rows} />
                  ) : null}
                </li>
              ))
            }
          </Group>
          <OpenList
            title="Skipped"
            listings={found.skipped}
            {...rows}
            action={(listing) => ({ label: "Don't skip", run: () => skip(listing, false) })}
          />
        </>
      ) : null}
    </div>
  );
}

/** The lists after a listing was skipped, or taken back, without asking eBay again. */
function moved(now: Matches, listing: OpenListing, skipped: boolean): Matches {
  const without = (list: OpenListing[]) => list.filter((each) => each.ebay_item_id !== listing.ebay_item_id);
  const home = listing.note || listing.suggestions.length ? "not_sure" : "not_in_cardlot";
  const lists = {
    ...now,
    not_sure: without(now.not_sure),
    not_in_cardlot: without(now.not_in_cardlot),
    skipped: without(now.skipped),
  };
  const to = skipped ? "skipped" : home;
  return { ...lists, [to]: [...lists[to], listing] };
}

interface RowProps {
  picks: Picks;
  busy: boolean;
  onPick: (itemId: string, card: CardFound | null) => void;
}

interface OpenListProps extends RowProps {
  title: string;
  about?: string;
  listings: OpenListing[];
  action: (listing: OpenListing) => { label: string; run: () => void };
}

function OpenList({ title, about, listings, action, ...rows }: OpenListProps) {
  return (
    <Group title={title} about={about} total={listings.length}>
      {(shown) =>
        listings.slice(0, shown).map((listing) => {
          const { label, run } = action(listing);
          return (
            <li key={listing.ebay_item_id}>
              <ListingLink listing={listing} />
              {listing.note ? <div className="sbWhat">{listing.note}</div> : null}
              {listing.can_pick ? <CardChoice listing={listing} {...rows} /> : null}
              <button className="btn2" disabled={rows.busy} onClick={run}>
                {label}
              </button>
            </li>
          );
        })
      }
    </Group>
  );
}

function CardChoice({ listing, picks, busy, onPick }: RowProps & { listing: OpenListing }) {
  const picked = picks[listing.ebay_item_id];
  return (
    <>
      {listing.suggestions.map((card) => (
        <label key={card.id} style={{ display: "block" }}>
          <input
            type="checkbox"
            checked={picked?.id === card.id}
            disabled={busy || isPickedElsewhere(picks, listing.ebay_item_id, card)}
            onChange={(e) => onPick(listing.ebay_item_id, e.target.checked ? card : null)}
          />{" "}
          <strong>{card.serial}</strong> {card.description}
        </label>
      ))}
      <OtherCard
        listing={listing}
        label={listing.suggestions.length ? "Another card" : "Pick the card"}
        picked={listing.suggestions.some((card) => card.id === picked?.id) ? undefined : picked}
        picks={picks}
        busy={busy}
        onPick={onPick}
      />
    </>
  );
}

const isPickedElsewhere = (picks: Picks, itemId: string, card: CardFound) =>
  Object.entries(picks).some(([id, picked]) => id !== itemId && picked.id === card.id);

interface OtherCardProps extends RowProps {
  listing: { ebay_item_id: string };
  label: string;
  picked?: CardFound;
}

/** Any card of ours, found by typing. */
function OtherCard({ listing, label, picked, picks, busy, onPick }: OtherCardProps) {
  const [open, setOpen] = useState(false);
  if (picked) {
    return (
      <div>
        Picked: <strong>{picked.serial}</strong> {picked.description}{" "}
        <button className="btn2" disabled={busy} onClick={() => onPick(listing.ebay_item_id, null)}>
          Take it back
        </button>
      </div>
    );
  }
  if (!open) {
    return (
      <>
        {" "}
        <button className="btn2" disabled={busy} onClick={() => setOpen(true)}>
          {label}
        </button>{" "}
      </>
    );
  }
  return (
    <CardPicker
      label="Which card is it?"
      picked={Object.values(picks).map((card) => card.id)}
      hideCosts={!can("see_cost")}
      onPick={({ id, serial, description }) => {
        setOpen(false);
        onPick(listing.ebay_item_id, { id, serial, description });
      }}
    />
  );
}

interface GroupProps {
  title: string;
  about?: string;
  total: number;
  children: (shown: number) => ReactNode;
}

function Group({ title, about, total, children }: GroupProps) {
  const [shown, setShown] = useState(ROWS_PER_STEP);
  if (!total) return null;
  return (
    <section aria-label={title}>
      <h3 style={{ margin: "0" }}>
        {title} ({total.toLocaleString("en-US")})
      </h3>
      {about ? <div className="sbWhat">{about}</div> : null}
      <ul className="sbList">{children(shown)}</ul>
      {shown < total ? (
        <button className="btn2" onClick={() => setShown(shown + ROWS_PER_STEP)}>
          Show {Math.min(ROWS_PER_STEP, total - shown)} more
        </button>
      ) : null}
    </section>
  );
}

function CardName({ card }: { card: CardFound }) {
  return (
    <span {...cardLink({ id: card.id, title: card.description })}>
      <strong>{card.serial}</strong> {card.description}
    </span>
  );
}

function ListingLink({ listing }: { listing: { ebay_item_id: string; title: string; link: string } }) {
  return (
    <a href={listing.link} target="_blank" rel="noreferrer">
      {listing.title || `Listing ${listing.ebay_item_id}`} ↗
    </a>
  );
}

// One card in Sabo's list: what we paid, both eBay prices, Sabo's advice, and the button that puts it on eBay.

import { useEffect, useState } from "react";
import { can } from "../../../lib/whoIsIn";
import { cardLink } from "../cards/cardLink";
import { useAction, useLoad } from "../../bookkeeping/useLoad";
import { costLabel } from "../cards/cardTableLogic";
import { ownerNote } from "../consignment/consignmentLogic";
import type { CardRow } from "../cards/cardsApi";
import { SeeOnEbay } from "../cards/SeeOnEbay";
import { formatCents, parseDollarsToCents } from "../purchase/purchaseLogic";
import { CardPhotoSlot } from "./CardPhotoSlot";
import { ExtraFees } from "./ExtraFees";
import { FillDetails } from "./FillDetails";
import { HowToSell } from "./HowToSell";
import { ListByHand } from "./ListByHand";
import type { Listers } from "./ListMany";
import { ListingPreview } from "./ListingPreview";
import {
  listOnEbay,
  loadListingFees,
  loadListingPreview,
  saveSeenSold,
  type Condition,
  type EbayPrice,
  type EbayStatus,
  type ListingChoices,
  type NewListing,
  type PriceCheck,
} from "./saboSellerApi";
import { CONDITIONS, advice, isGraded, listingBlock, textToCopy } from "./saboSellerLogic";
import { isAuction, listingTerms, startingWay, wayBlock, wayInWords, type SellingWay } from "./sellingWay";

interface SellerCardProps {
  card: CardRow;
  check: PriceCheck | undefined;
  status: EbayStatus | null;
  /** Our policies on eBay, once it is connected. */
  choices: ListingChoices | null;
  /** The price a person already chose, for the price box. Null starts it with Sabo's suggestion. */
  startPriceCents: number | null;
  /** Asks the server for this card's check again, after a photo or a sold price was added. */
  recheck: () => void;
  many: Many;
}

/** For listing several at once (ListMany.tsx). */
interface Many {
  ticked: boolean;
  tick: (on: boolean) => void;
  listers: Listers;
}

const asPrice = (cents: number | null) => (cents === null ? "" : (cents / 100).toFixed(2));

export function SellerCard({ card, check, status, choices, startPriceCents, recheck, many }: SellerCardProps) {
  return (
    <li className={check?.sell ? "card saboSeller-card sell" : "card saboSeller-card"}>
      <div className="saboSeller-title">
        <span className="card-table-serial">{card.serial}</span>
        <b>
          <span {...cardLink({ id: card.id, title: card.description, sport: card.sport })}>{card.description}</span>
        </b>
        <span>{ownerNote(card) || `Paid ${costLabel(card, formatCents)}`}</span>
      </div>
      {card.waiting_for ? (
        <p role="alert" className="purchase-error">
          Waiting for payment from {card.waiting_for}. Cancel that sale first if this card should go on eBay.
        </p>
      ) : null}
      {check ? (
        <>
          <div className="saboSeller-prices">
            <Found label="Last sold on eBay" found={check.sold} />
            <Found label="Listed now, cheapest" found={check.listed} />
            {check.sold ? null : <SeenSold card={card} check={check} onSaved={recheck} />}
          </div>
          <p className="saboSeller-advice">{advice(check)}</p>
          {/* A new suggestion starts the price box over. */}
          <ListingForm
            key={check.suggested_price_cents}
            card={card}
            check={check}
            status={status}
            choices={choices}
            startPriceCents={startPriceCents}
            onPhotoAdded={recheck}
            many={many}
          />
        </>
      ) : null}
    </li>
  );
}

function Found({ label, found }: { label: string; found: EbayPrice | null }) {
  return (
    <div>
      <span className="lbl">{label}</span>
      {found ? (
        <a href={found.url} target="_blank" rel="noreferrer" title={found.title}>
          {formatCents(found.price_cents)}
          {found.sold_on ? ` on ${found.sold_on}` : ""}
        </a>
      ) : (
        <span>—</span>
      )}
    </div>
  );
}

/** eBay's own pages for this card, for a person to look at, and a sold price to note down. Sabo never uses that
 * price for advice: eBay's rules don't allow it (#265). */
function SeenSold({ card, check, onSaved }: { card: CardRow; check: PriceCheck; onSaved: () => void }) {
  const [typed, setTyped] = useState(asPrice(check.seen_sold_price_cents));
  const { busy, error, run } = useAction();
  const cents = parseDollarsToCents(typed);
  const save = () => run(() => saveSeenSold(card.id, cents || null), onSaved);
  return (
    <div>
      <SeeOnEbay forSale={check.listed_search_url} sold={check.sold_search_url} />
      <span className="saboSeller-typed">
        <input
          className="in"
          inputMode="decimal"
          placeholder="Sold for $"
          disabled={!can("edit_cards")}
          aria-label={`Sold price of ${card.serial}`}
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          onKeyDown={(e) => (e.key === "Enter" ? save() : undefined)}
        />
        <button
          className="btn2"
          hidden={!can("edit_cards")}
          disabled={busy || (typed.trim() !== "" && cents === null)}
          onClick={save}
        >
          Use
        </button>
      </span>
      <Problem text={error} />
    </div>
  );
}

interface ListingFormProps {
  card: CardRow;
  check: PriceCheck;
  status: EbayStatus | null;
  choices: ListingChoices | null;
  startPriceCents: number | null;
  onPhotoAdded: () => void;
  many: Many;
}

/** The card's saved condition when it matches one of eBay's words, else the first choice. */
function savedCondition(saved: string | undefined): Condition {
  return CONDITIONS.find((each) => each.value === saved)?.value ?? CONDITIONS[0].value;
}

function ListingForm({ card, check, status, choices, startPriceCents, onPhotoAdded, many }: ListingFormProps) {
  const [price, setPrice] = useState(asPrice(startPriceCents ?? check.suggested_price_cents));
  // null until a person picks one: until then the card's saved condition is used.
  const [pickedCondition, setPickedCondition] = useState<Condition | null>(null);
  const [shippingId, setShippingId] = useState(""); // "" is the usual policy
  // null until a person changes something: until then the business's usual way is used.
  const [changedWay, setChangedWay] = useState<SellingWay | null>(null);
  const [wantsByHand, setByHand] = useState(false);
  const [listing, setListing] = useState<NewListing | null>(null);
  const { busy, error, run } = useAction();
  // Asked again when a photo is added, so what is missing stays right.
  const preview = useLoad(() => loadListingPreview(card.id), `${card.id}-${check.photos.join(",")}`);
  const condition = pickedCondition ?? savedCondition(preview.data?.condition);
  const graded = preview.data ? preview.data.graded : isGraded(card.description);
  const priceCents = parseDollarsToCents(price);
  const usual = preview.data?.usual_way;
  const way = changedWay ?? startingWay(usual, card.group_count);
  const auction = isAuction(way);
  const priceLabel = auction ? "Starting price" : card.group_count > 1 ? "Price each" : "Price";
  const block = listingBlock(check, status, price) || wayBlock(way, priceCents, card.group_count);
  const policies = choices?.shipping ?? [];
  const shipping = policies.find((policy) => policy.id === (shippingId || choices?.usual_shipping_id))?.name;
  const conditionLabel = CONDITIONS.find((each) => each.value === condition)?.label ?? "";
  // Not connected, or eBay just refused or didn't answer: then the way by hand is there at once.
  const byHand =
    card.group_count === 1 && (wantsByHand || Boolean(error) || (status !== null && !status.ready_to_list));

  const asked = [card.id, priceCents ?? 0, condition, shippingId, listingTerms(way, card.group_count)] as const;
  const list = () => run(async () => setListing(await listOnEbay(...asked)));
  const { listers } = many;
  useEffect(() => {
    const all = listers.current;
    all.set(card.id, async () => {
      if (block) return block;
      let why = "";
      await run(async () => {
        try {
          setListing(await listOnEbay(...asked));
        } catch (problem) {
          why = problem instanceof Error ? problem.message : "That did not work.";
          throw problem;
        }
      });
      return why;
    });
    return () => void all.delete(card.id);
  });

  if (listing) {
    return (
      <p className="saboSeller-done">
        ✓ {listing.is_test ? "Test listing made on eBay's pretend site" : "Listed on eBay"} for{" "}
        {formatCents(listing.price_cents)}.{listing.how ? ` ${listing.how}.` : ""}{" "}
        <a href={listing.url} target="_blank" rel="noreferrer">
          See it ↗
        </a>
      </p>
    );
  }
  const photoSlots = (["front", "back"] as const).map((side) => (
    <CardPhotoSlot
      key={side}
      cardId={card.id}
      serial={card.serial}
      side={side}
      hasPhoto={check.photos.includes(side)}
      onAdded={onPhotoAdded}
    />
  ));
  const canList = can("list_on_ebay");
  return (
    <div className="saboSeller-listing">
      <ListingPreview
        serial={card.serial}
        preview={preview.data}
        error={preview.error}
        priceCents={priceCents}
        priceLabel={priceLabel}
        conditionLabel={conditionLabel}
        shipping={shipping ?? "Our usual eBay shipping policy, from eBay set-up."}
        toFill={
          can("edit_cards") ? (
            <FillDetails cardId={card.id} toFill={preview.data?.to_fill ?? []} onSaved={preview.reload} />
          ) : null
        }
        photos={photoSlots}
      />
      {graded ? null : (
        <label>
          <span className="lbl">Condition</span>
          <select className="in" value={condition} onChange={(e) => setPickedCondition(e.target.value as Condition)}>
            {CONDITIONS.map((each) => (
              <option key={each.value} value={each.value}>
                {each.label}
              </option>
            ))}
          </select>
        </label>
      )}
      {policies.length > 1 ? (
        <label>
          <span className="lbl">Shipping</span>
          <select
            className="in"
            value={shippingId || choices?.usual_shipping_id}
            onChange={(e) => setShippingId(e.target.value)}
          >
            {policies.map((policy) => (
              <option key={policy.id} value={policy.id}>
                {policy.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <HowToSell
        serial={card.serial}
        way={way}
        groupCount={card.group_count}
        usual={usual}
        change={(changes) => setChangedWay({ ...way, ...changes })}
      />
      <label>
        <span className="lbl">{priceLabel}</span>
        <input
          className="in"
          inputMode="decimal"
          aria-label={`${priceLabel} for ${card.serial}`}
          value={price}
          onChange={(e) => setPrice(e.target.value)}
        />
      </label>
      <div hidden={!canList}>
        <button className={check.sell ? "btn" : "btn2"} disabled={busy || block !== ""} onClick={list}>
          {busy ? "Listing…" : listLabel(priceCents, auction, way.startsAt !== "")}
        </button>
        {block ? (
          <div className="saboSeller-block">{block}</div>
        ) : (
          <>
            <label className="saboSeller-tick">
              <input type="checkbox" checked={many.ticked} onChange={(event) => many.tick(event.target.checked)} />
              List {card.serial} together with others
            </label>
            <ExtraFees key={JSON.stringify(asked)} ask={() => loadListingFees(...asked)} disabled={busy} />
          </>
        )}
      </div>
      <Problem text={error} />
      {byHand && preview.data ? (
        <ListByHand
          cardId={card.id}
          serial={card.serial}
          text={textToCopy(card.serial, preview.data, conditionLabel, priceCents, wayInWords(way))}
          priceCents={priceCents}
          justFailed={Boolean(error)}
          onListed={(url) => setListing({ listing_id: "", url, price_cents: priceCents ?? 0, is_test: false })}
        />
      ) : card.group_count === 1 ? (
        <button className="linkish" onClick={() => setByHand(true)}>
          {canList ? "List it on eBay's own site instead" : "See the details to copy"}
        </button>
      ) : null}
    </div>
  );
}

function listLabel(priceCents: number | null, auction: boolean, isLater: boolean): string {
  const what = auction ? (isLater ? "Plan the auction" : "Start the auction") : isLater ? "Plan it" : "List it";
  return priceCents === null ? what : `${what} ${auction ? "at" : "for"} ${formatCents(priceCents)}`;
}

function Problem({ text }: { text: string }) {
  return text ? (
    <div role="alert" className="purchase-error">
      {text}
    </div>
  ) : null;
}

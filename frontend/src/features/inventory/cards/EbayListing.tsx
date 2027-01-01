/**
 * The card's eBay listing on its page (#228): a lasting "See it on eBay" link once it is listed, with a button to end the listing; for a card on Hold,
 * "Sell on eBay", which opens Sabo's assistant on this one card; or, for a card listed on eBay's own site without
 * CARDLOT, a box to paste the finished listing's link.
 */

import { uses } from "../../../lib/features";
import { useState } from "react";
import { wentWrong } from "../../../lib/apiClient";
import { can, canSellOnEbay } from "../../../lib/whoIsIn";
import { formatCents, parseDollarsToCents } from "../purchase/purchaseLogic";
import type { CardRecord } from "./cardEditLogic";
import { SaboSeller } from "../saboSeller/SaboSeller";
import { takeOffEbay } from "../../sabo/stillLiveApi";
import { markListedByHand, type CardRow } from "./cardsApi";

interface Props {
  card: CardRecord;
  onListed: (changes: Partial<CardRecord>) => void;
}

export function EbayListing({ card, onListed }: Props) {
  const [open, setOpen] = useState(false);
  const [selling, setSelling] = useState(false);
  const [link, setLink] = useState("");
  const [price, setPrice] = useState(card.listed_price_cents === null ? "" : formatCents(card.listed_price_cents));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [isSure, setSure] = useState(false);
  const cents = parseDollarsToCents(price);

  const takeOff = async () => {
    setBusy(true);
    setError("");
    try {
      await takeOffEbay(card.id);
      onListed({ status: "hold", ebay_item_id: "", ebay_url: "", ebay_how: "", listed_date: null });
    } catch (problem) {
      setError(wentWrong(problem));
    }
    setSure(false);
    setBusy(false);
  };

  if (card.ebay_url) {
    return (
      <div className="card-field">
        <span className="lbl">On eBay</span>
        <span className="card-field-value">
          <a href={card.ebay_url} target="_blank" rel="noreferrer">
            See it on eBay ↗
          </a>
          {card.listed_price_cents === null ? "" : ` at ${formatCents(card.listed_price_cents)}`}
          {card.ebay_how ? ` · ${card.ebay_how}` : ""}
          {card.listed_date ? `, listed ${card.listed_date}` : ""}{" "}
          {card.status === "listed" && !card.sold_on_ebay && uses("ebay") && can("list_on_ebay") ? (
            isSure ? (
              <>
                {card.ebay_how?.startsWith("In a lot") ? "This ends the whole lot. " : ""}
                <button className="btn" disabled={busy} onClick={takeOff}>
                  {busy ? "Ending…" : "Yes, end it"}
                </button>{" "}
                <button className="btn2" disabled={busy} onClick={() => setSure(false)}>
                  Keep it
                </button>
              </>
            ) : (
              <button className="btn2" onClick={() => setSure(true)}>
                End the listing
              </button>
            )
          ) : null}
        </span>
        {error ? (
          <div role="alert" className="purchase-error">
            {error}
          </div>
        ) : null}
      </div>
    );
  }
  if (!uses("ebay")) return null;
  if ((card.status !== "hold" && card.status !== "listed") || !can("list_on_ebay")) return null;
  if (!open) {
    return (
      <div className="card-field">
        <span className="lbl">On eBay</span>
        <span className="card-field-value">
          {card.status === "hold" && canSellOnEbay() ? (
            <button className="btn" onClick={() => setSelling(true)}>
              Sell on eBay
            </button>
          ) : null}{" "}
          <button className="btn2" onClick={() => setOpen(true)}>
            Listed it on eBay myself
          </button>
        </span>
        {selling ? (
          <SaboSeller
            only={[card as unknown as CardRow]}
            onClose={() => {
              setSelling(false);
              onListed({}); // the card may be Listed now: its page loads again
            }}
          />
        ) : null}
      </div>
    );
  }

  const save = async () => {
    if (!cents) return;
    setBusy(true);
    setError("");
    try {
      onListed(await markListedByHand(card.id, link.trim(), cents));
      setOpen(false);
    } catch (problem) {
      setError(wentWrong(problem));
    }
    setBusy(false);
  };

  return (
    <div className="card-field">
      <span className="lbl">Paste the link of the finished eBay listing</span>
      <input
        className="in"
        aria-label="eBay listing link"
        placeholder="https://www.ebay.com/itm/…"
        value={link}
        onChange={(e) => setLink(e.target.value)}
      />
      <input
        className="in"
        inputMode="decimal"
        aria-label="Asking price on eBay"
        placeholder="Price $"
        value={price}
        onChange={(e) => setPrice(e.target.value)}
      />
      <button className="btn" disabled={busy || !link.trim() || !cents} onClick={save}>
        Save the listing
      </button>
      {error ? (
        <div role="alert" className="purchase-error">
          {error}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Listing a card on eBay's own site, when eBay isn't connected or doesn't answer (#228): the filled-in details to copy,
 * the way to eBay's listing page, and a box for the finished listing's link. Saving that marks the card Listed.
 */

import { useState } from "react";
import { can } from "../../../lib/whoIsIn";
import { useAction } from "../../bookkeeping/useLoad";
import { markListedByHand } from "../cards/cardsApi";

const ACTIVE_LISTINGS = "https://www.ebay.com/sh/lst/active";
const NEW_LISTING = "https://www.ebay.com/sl/sell";

interface ListByHandProps {
  cardId: number;
  serial: string;
  /** What to copy, a line per detail. */
  text: string;
  priceCents: number | null;
  /** CARDLOT just tried and failed: without an answer, eBay may have listed it all the same. */
  justFailed: boolean;
  onListed: (link: string) => void;
}

export function ListByHand({ cardId, serial, text, priceCents, justFailed, onListed }: ListByHandProps) {
  const [link, setLink] = useState("");
  const [copied, setCopied] = useState("");
  const { busy, error, run } = useAction();
  const canList = can("list_on_ebay");
  const byHand = () => setCopied("Select the text and copy it by hand.");
  const copy = () => {
    // Browsers only allow copying on a secure address.
    if (!navigator.clipboard) return byHand();
    navigator.clipboard.writeText(text).then(() => setCopied("Copied."), byHand);
  };
  const save = () =>
    void run(async () => {
      await markListedByHand(cardId, link.trim(), priceCents ?? 0);
      onListed(link.trim());
    });
  return (
    <section className="saboSeller-preview" aria-label={`List ${serial} on eBay's own site`}>
      <b>List it on eBay&apos;s own site</b>
      {justFailed ? (
        <div className="purchase-warning">
          Look at{" "}
          <a href={ACTIVE_LISTINGS} target="_blank" rel="noreferrer">
            our eBay listings
          </a>{" "}
          first: if eBay didn&apos;t answer, the card may be listed already. Then only paste its link.
        </div>
      ) : null}
      <pre className="saboSeller-copy">{text}</pre>
      <button className="btn2" onClick={copy}>
        Copy the details
      </button>{" "}
      <span role="status">{copied}</span>{" "}
      <a href={NEW_LISTING} target="_blank" rel="noreferrer">
        Start a listing on eBay ↗
      </a>
      <label hidden={!canList}>
        <span className="lbl">Then paste the finished listing&apos;s link</span>
        <input
          className="in"
          placeholder="https://www.ebay.com/itm/…"
          value={link}
          onChange={(e) => setLink(e.target.value)}
        />
      </label>
      <button className="btn" hidden={!canList} disabled={busy || !link.trim() || !priceCents} onClick={save}>
        It&apos;s listed
      </button>
      {priceCents || !canList ? null : (
        <div className="saboSeller-block">Type the price you listed it for in the price box.</div>
      )}
      {error ? (
        <div role="alert" className="purchase-error">
          {error}
        </div>
      ) : null}
    </section>
  );
}

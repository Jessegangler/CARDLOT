// Settings › My business: the text under every new eBay listing (#494). Only someone who may change the business
// settings sees it.

import { useState, type FormEvent } from "react";
import { useAction, useLoad } from "../bookkeeping/useLoad";
import { loadListingText, saveListingText } from "./businessApi";

// As long as backend/cardlot/services/ebay_listing_text.py takes.
const MOST_LETTERS = 1000;

export function EbayListingText({ say }: { say: (text: string) => void }) {
  const saved = useLoad(loadListingText);
  const saving = useAction();
  /** The text as it is being changed, or null while it is as saved. */
  const [changed, setChanged] = useState<string | null>(null);
  const problem = saving.error || saved.error;

  const save = (event: FormEvent) => {
    event.preventDefault();
    if (changed === null) return;
    void saving.run(async () => {
      await saveListingText(changed);
      setChanged(null);
      say("Text saved. New eBay listings use it.");
    }, saved.reload);
  };

  return (
    <form className="card set-card" onSubmit={save}>
      <b>Text under every eBay listing</b>
      <div className="set-about">
        It stands under the card&apos;s title in listings you make from now on. eBay doesn&apos;t allow an email
        address, a phone number or a web address in it.
      </div>
      {saved.data ? (
        <>
          <textarea
            className="in"
            aria-label="Text under every eBay listing"
            rows={4}
            maxLength={MOST_LETTERS}
            value={changed ?? saved.data.text}
            onChange={(event) => setChanged(event.target.value)}
          />
          <div>
            <button className="btn" disabled={changed === null || saving.busy}>
              Save the text
            </button>
          </div>
        </>
      ) : null}
      {problem ? (
        <div role="alert" className="set-error">
          {problem}
        </div>
      ) : null}
    </form>
  );
}

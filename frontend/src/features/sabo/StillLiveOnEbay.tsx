/**
 * Cards that left us while Listed, whose eBay listing may still be for sale (#231, step 1). Works without eBay
 * connected: a person ends the listing on eBay (More actions, End listing) and ticks it here. With eBay connected,
 * a listing CARDLOT made also gets "End the listing" (step 2), which ends it on eBay and checks that it ended.
 */

import { useState } from "react";
import { ApiError } from "../../lib/apiClient";
import { can } from "../../lib/whoIsIn";
import { useLoad } from "../bookkeeping/useLoad";
import { cardLink, useCardSaved } from "../inventory/cards/cardLink";
import { endListing, loadStillLive, tickEnded } from "./stillLiveApi";

export function StillLiveOnEbay() {
  const list = useLoad(loadStillLive);
  useCardSaved(list.reload);
  const [busy, setBusy] = useState(0);
  const [error, setError] = useState("");

  const run = async (rowId: number, action: (rowId: number) => Promise<unknown>) => {
    setBusy(rowId);
    setError("");
    try {
      await action(rowId);
      list.reload();
    } catch (problem) {
      setError(problem instanceof ApiError ? problem.message : "Something went wrong. Try again.");
    }
    setBusy(0);
  };

  if (list.error) return <div className="sbWhat">{list.error}</div>;
  if (!list.data) return <div className="sbWhat">Loading…</div>;
  if (list.data.length === 0) return <div className="sbWhat">No card that left us is still listed on eBay.</div>;
  return (
    <div>
      <div className="sbWhat" role="alert">
        {list.data.length === 1
          ? "1 card left us while it was listed on eBay."
          : `${list.data.length} cards left us while they were listed on eBay.`}{" "}
        On eBay: More actions, End listing. Then tick it here.
      </div>
      <ul className="sbList">
        {list.data.map((row) => (
          <li key={row.id}>
            <span {...cardLink({ id: row.card_id, title: row.description })}>
              <strong>{row.serial}</strong> {row.description}
            </span>
            , {row.how}. {row.say}{" "}
            <a href={row.link} target="_blank" rel="noreferrer">
              {row.ebay_item_id ? "Open the listing ↗" : "Open my eBay listings ↗"}
            </a>{" "}
            {row.can_end && can("list_on_ebay") ? (
              <>
                <button className="btn" disabled={busy === row.id} onClick={() => run(row.id, endListing)}>
                  {row.lower_to
                    ? `Lower it to ${row.lower_to} on eBay`
                    : row.take_out
                      ? "Take it out of the listing"
                      : "End the listing"}
                </button>{" "}
              </>
            ) : null}
            <button
              className="btn2"
              hidden={!can("list_on_ebay")}
              disabled={busy === row.id}
              onClick={() => run(row.id, tickEnded)}
            >
              The listing is ended
            </button>
            {row.end_problem ? (
              <div className="sbWhat" role="alert">
                CARDLOT tried to end it and couldn't: {row.end_problem}
              </div>
            ) : null}
          </li>
        ))}
      </ul>
      {error ? <div role="alert">{error}</div> : null}
    </div>
  );
}

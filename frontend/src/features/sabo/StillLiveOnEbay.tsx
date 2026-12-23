/**
 * Cards that left us while Listed, whose eBay listing may still be for sale (#231, step 1). Works without eBay
 * connected: a person ends the listing on eBay (More actions, End listing) and ticks it here.
 */

import { useState } from "react";
import { ApiError } from "../../lib/apiClient";
import { useLoad } from "../bookkeeping/useLoad";
import { cardLink, useCardSaved } from "../inventory/cards/cardLink";
import { loadStillLive, tickEnded } from "./stillLiveApi";

export function StillLiveOnEbay() {
  const list = useLoad(loadStillLive);
  useCardSaved(list.reload);
  const [busy, setBusy] = useState(0);
  const [error, setError] = useState("");

  const tick = async (rowId: number) => {
    setBusy(rowId);
    setError("");
    try {
      await tickEnded(rowId);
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
            <button className="btn2" disabled={busy === row.id} onClick={() => tick(row.id)}>
              The listing is ended
            </button>
          </li>
        ))}
      </ul>
      {error ? <div role="alert">{error}</div> : null}
    </div>
  );
}

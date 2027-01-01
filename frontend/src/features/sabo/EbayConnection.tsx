/**
 * The eBay connection on Sabo's Operations page (#231, step 5): when eBay last answered and, when it doesn't work, what
 * stopped, since when, how to fix it, and every card that could sell twice with its link. The guide on
 * the Connections page connects it again.
 */

import { guideOf } from "../../lib/connections";
import { goTo } from "../../lib/goTo";
import { serverTime } from "../../lib/serverTime";
import { can } from "../../lib/whoIsIn";
import { useLoad } from "../bookkeeping/useLoad";
import { loadEbayHealth } from "./ebayHealthApi";
import "../inventory/inventory.css";

export function EbayConnection() {
  const { data, error } = useLoad(loadEbayHealth);
  if (error) return <div className="sbWhat">{error}</div>;
  if (!data) return null;
  const { problem } = data;
  return (
    <div>
      {problem ? (
        <div role="alert" className="purchase-warning">
          <b>{problem.title}</b>
          <div>{problem.body}</div>
        </div>
      ) : null}
      <div className="sbWhat">
        {data.connected ? null : "eBay is not connected: end listings by hand, and tick them here. "}
        {data.last_checked_at ? `Last checked eBay ${when(data.last_checked_at)}.` : ""}{" "}
        {data.connected && can("connect") ? (
          <button className={data.sign_in_helps ? "btn" : "btn2"} onClick={() => goTo(guideOf("ebay"))}>
            Connect eBay again
          </button>
        ) : null}
      </div>
      {data.at_risk.length ? (
        <>
          <div className="sbWhat">These could sell twice. End them by hand on eBay if they leave:</div>
          <ul className="sbList">
            {data.at_risk.map((card) => (
              <li key={card.card_id}>
                <strong>{card.serial}</strong> {card.description}{" "}
                <a href={card.link} target="_blank" rel="noreferrer">
                  Open it on eBay ↗
                </a>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}

function when(iso: string): string {
  return serverTime(iso).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
}

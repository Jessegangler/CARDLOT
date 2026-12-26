/**
 * The eBay connection on Sabo's Operations page (#231, step 5): when eBay last answered and, when it doesn't work, what
 * stopped, since when, how to fix it, and every card that could sell twice with its link. Jesse can connect again here.
 */

import { useState } from "react";
import { serverTime } from "../../lib/serverTime";
import { can } from "../../lib/whoIsIn";
import { useLoad } from "../bookkeeping/useLoad";
import { SignIn } from "../inventory/saboSeller/EbaySetup";
import { loadEbayHealth } from "./ebayHealthApi";
import "../inventory/inventory.css";
import "../inventory/saboSeller/saboSeller.css";

export function EbayConnection() {
  const { data, error, reload } = useLoad(loadEbayHealth);
  const [connecting, setConnecting] = useState(false);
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
        {data.connected && !connecting && can("connect") ? (
          <button className={data.sign_in_helps ? "btn" : "btn2"} onClick={() => setConnecting(true)}>
            Connect eBay again
          </button>
        ) : null}
      </div>
      {connecting ? (
        <div className="saboSeller-setup">
          <SignIn
            comesBack={data.comes_back}
            onDone={() => {
              setConnecting(false);
              reload();
            }}
          />
        </div>
      ) : null}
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

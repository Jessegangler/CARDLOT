// Settings › My business: what the business uses (#492). Turning something off hides its pages for everyone and changes
// nothing else. Only someone who may change the business settings sees it.

import { useState } from "react";
import { loadFeatures, switchFeature, type FeatureSwitch } from "../../lib/featureSwitch";
import { useAction, useLoad } from "../bookkeeping/useLoad";
import { Toggle } from "./Toggle";

/** What each one takes along, so nobody has to try it to find out. */
const HIDES: Record<string, string> = {
  ebay: "Listing cards with Sabo, eBay's figures and its connection",
  whatnot: "Streams, Whatnot's figures and its connection",
  in_person: "Card shows, and planning them with Sabo and on the calendar",
  direct: "Sell to a buyer, and sales that wait for a payment",
  trades: "Trade cards, also at a card show",
  grading: "Sending cards out, and Inventory › At grader",
  consignment: "Inventory › Consignment, and cards with a seller",
  low_value: "Inventory › Low-value cards, and selling from the pile",
  youtube: "YouTube's figures and its connection",
  bank: "The notes that no bank is connected, and its line under Connections. Statement files always work",
  paypal: "The notes that no PayPal file came in yet, and its card under Connections",
  venmo: "The notes that no Venmo file came in yet, and its card under Connections",
  mileage: "Operations › Mileage log, and the drive to each card show",
  workers: "Operations › Workers: who works for you, and what contractors were paid",
  todos: "Every board on Home, and the to-dos Sabo suggests",
};

export function WhatWeUse({ say }: { say: (text: string) => void }) {
  const features = useLoad(loadFeatures);
  const saving = useAction();
  /** The one that still has something open, while asking whether to turn it off all the same. */
  const [asking, setAsking] = useState<string | null>(null);
  const problem = saving.error || features.error;

  const flip = ({ key, name, on }: FeatureSwitch) => {
    setAsking(null);
    void saving.run(async () => {
      await switchFeature(key, !on);
      say(`${name} is ${on ? "off" : "on"}.`);
    }, features.reload);
  };

  return (
    <section className="card set-card" aria-label="What we use">
      <div>
        <b>What we use</b>
        <div className="set-about">
          Turning one off hides it for everyone. Nothing is deleted, no figure changes, and turning it on brings it
          back.
        </div>
      </div>
      {(features.data ?? []).map((feature) => (
        <div key={feature.key} className="set-row">
          <div>
            {feature.name}
            <div className="set-about">{HIDES[feature.key]}</div>
            {asking === feature.key ? (
              <div role="alert">
                <p>Still open: {feature.still_open.join(", ")}. It keeps showing in your notifications.</p>
                <div className="set-row-buttons">
                  <button className="btn" disabled={saving.busy} onClick={() => flip(feature)}>
                    Turn it off
                  </button>
                  <button className="btn2" onClick={() => setAsking(null)}>
                    Keep it on
                  </button>
                </div>
              </div>
            ) : null}
          </div>
          <Toggle
            on={feature.on}
            label={feature.name}
            disabled={saving.busy}
            flip={() => (feature.on && feature.still_open.length ? setAsking(feature.key) : flip(feature))}
          />
        </div>
      ))}
      {problem ? (
        <div role="alert" className="set-error">
          {problem}
        </div>
      ) : null}
    </section>
  );
}

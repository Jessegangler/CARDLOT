// What a screen shows in place of data it doesn't have yet. Two kinds, so nobody hunts for a switch that isn't there
// (issue 199):
// - "connect": the code is done and a person has to connect something. One button for each, which opens its own guide
//   and comes back here (#440).
// - "build": nobody can connect it yet. Says so.
// Use it anywhere something isn't hooked up, so every such note looks the same. Never fill the gap with made-up data.

import { useState } from "react";
import { mayFollow } from "./access";
import { CONNECTION_NAMES, CONNECTIONS_TAB, guideOf, type Connection } from "./connections";
import { usesChannel } from "./features";
import { switchFeature } from "./featureSwitch";
import { goTo } from "./goTo";
import { can } from "./whoIsIn";
import "./notConnected.css";

type NotConnectedProps =
  | {
      kind: "connect";
      /** A full sentence: "News from eBay will show here." */
      what: string;
      /** The connections still missing. */
      needs: Connection[];
    }
  | {
      kind: "build";
      what: string;
      /** Optional: what it will need once built, e.g. "an email service and phone push". */
      needs?: string;
    };

export function NotConnected(props: NotConnectedProps) {
  if (props.kind === "build") {
    return (
      <div className="not-connected" role="note">
        <b>Still to be built.</b> {props.what}{" "}
        <span>Nothing to connect yet{props.needs ? `; it will need ${props.needs}` : ""}.</span>
      </div>
    );
  }
  // Nothing to connect for what the business doesn't use (#492).
  const needs = props.needs.filter(usesChannel);
  if (needs.length === 0) return null;
  const names = needs.map((need) => CONNECTION_NAMES[need].to);
  const mayConnect = can("connect") && mayFollow(CONNECTIONS_TAB);
  return (
    <div className="not-connected not-connected-service" role="note">
      <div>
        <b>You&apos;re not connected to {listed(names)} yet.</b>
        <div>{props.what}</div>
      </div>
      {mayConnect ? (
        <div className="not-connected-buttons">
          {needs.map((need) => (
            <button key={need} className="btn" onClick={() => goTo(guideOf(need))}>
              Connect {CONNECTION_NAMES[need].to}
            </button>
          ))}
        </div>
      ) : (
        <span>Ask the owner to connect {listed(names)}.</span>
      )}
      <NotUsed services={needs} />
    </div>
  );
}

/** Every one of these has its own switch, so `services` are names of features too. */
const SERVICE_NAMES: Record<string, string> = {
  bank: "the bank connection",
  ebay: "eBay",
  whatnot: "Whatnot",
  youtube: "YouTube",
  paypal: "PayPal files",
  venmo: "Venmo files",
};

/** "We don't use this": hides the service for everyone. It comes back on the Connections page. */
export function NotUsed({ services }: { services: string[] }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!can("business")) return null;
  if (!asking) {
    return (
      <button className="linkish not-connected-unused" onClick={() => setAsking(true)}>
        We don&apos;t use this
      </button>
    );
  }
  const hide = async (service: string) => {
    setBusy(true);
    setError("");
    try {
      await switchFeature(service, false);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "That didn't work. Try again.");
    }
    setBusy(false);
  };
  return (
    <div className="not-connected-ask">
      <div>
        Hide it everywhere in CARDLOT, for everyone? Nothing is deleted, and it comes back under Settings, Connections.
      </div>
      {error ? <div role="alert">{error}</div> : null}
      <div className="not-connected-buttons">
        {services.map((service) => (
          <button key={service} className="btn2" disabled={busy} onClick={() => void hide(service)}>
            Hide {SERVICE_NAMES[service]}
          </button>
        ))}
        <button className="btn2" onClick={() => setAsking(false)}>
          Keep {services.length > 1 ? "them" : "it"}
        </button>
      </div>
    </div>
  );
}

const listed = (names: string[]) => new Intl.ListFormat("en-US").format(names);

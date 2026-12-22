// What a screen shows in place of data it doesn't have yet. Two kinds, so nobody hunts for a switch that isn't there
// (issue 199):
// - "connect": the code is done and a person has to connect something. Says who does it and where, with a button.
// - "build": nobody can connect it yet. Says so, and links the plan on GitHub.
// Use it anywhere something isn't hooked up, so every such note looks the same. Never fill the gap with made-up data.

import { CONNECT, type Connection } from "./connections";
import { goTo } from "./goTo";
import "./notConnected.css";

const ISSUES = "https://github.com/Jessegangler/CARDLOT/issues/";

type NotConnectedProps =
  | {
      kind: "connect";
      /** A full sentence: "News from eBay will show here." */
      what: string;
      /** The connections still missing; each says who connects it and where. */
      needs: Connection[];
    }
  | {
      kind: "build";
      what: string;
      /** The GitHub issue with the plan; leave out when there is none yet. */
      plan?: number;
      /** Optional: what it will need once built, e.g. "an email service and phone push". */
      needs?: string;
    };

export function NotConnected(props: NotConnectedProps) {
  if (props.kind === "build") {
    return (
      <div className="not-connected" role="note">
        <b>Still to be built.</b> {props.what}{" "}
        <span>Nothing to connect yet{props.needs ? `; it will need ${props.needs}` : ""}.</span>{" "}
        {props.plan ? (
          <a href={`${ISSUES}${props.plan}`} target="_blank" rel="noreferrer">
            See the plan
          </a>
        ) : null}
      </div>
    );
  }
  return (
    <div className="not-connected" role="note">
      <b>Not connected yet.</b> {props.what}
      {props.needs.map((need) => {
        const { how, link } = CONNECT[need];
        return (
          <span key={need} className="not-connected-how">
            {" "}
            <b>To connect it:</b> {how}.{" "}
            {link ? (
              <button className="linkish" onClick={() => goTo(link)}>
                Go there
              </button>
            ) : null}
          </span>
        );
      })}
    </div>
  );
}

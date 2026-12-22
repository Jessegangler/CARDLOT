// What a screen shows in place of data it doesn't have yet. Two kinds, so nobody hunts for a switch that isn't there
// (issue 199):
// - "connect": the code is done and a person has to connect something. Says who does it and where, with a button.
// - "build": nobody can connect it yet. Says so, and links the plan on GitHub.
// Use it anywhere something isn't hooked up, so every such note looks the same. Never fill the gap with made-up data.

import { goTo, type AppLink } from "./goTo";
import "./notConnected.css";

const ISSUES = "https://github.com/Jessegangler/CARDLOT/issues/";

/** Where each connection is made today. The keys go on the PC that runs CARDLOT first (docs/GO_LIVE.md). */
export const CONNECT = {
  ebay: {
    how: "Jesse signs in to eBay under Sabo › Sell on eBay, once CARDLOT's eBay keys are on the PC (#91)",
    link: { screen: "sabo", tab: "sell" },
  },
  whatnot: {
    how: "a read-only Whatnot key goes on the PC that runs CARDLOT (docs/GO_LIVE.md, “Outside analytics”)",
    link: null,
  },
  youtube: {
    how: "a YouTube API key goes on the PC that runs CARDLOT (docs/GO_LIVE.md, “Outside analytics”)",
    link: null,
  },
} satisfies Record<string, { how: string; link: AppLink | null }>;

export type Connection = keyof typeof CONNECT;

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

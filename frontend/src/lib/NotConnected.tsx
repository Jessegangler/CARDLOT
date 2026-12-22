// What a screen shows in place of data it doesn't have yet. Two kinds, so nobody hunts for a switch that isn't there
// (issue 199):
// - "connect": the code is done and a person has to connect something. Says who does it and where, with a button.
// - "build": nobody can connect it yet. Says so, and links the plan on GitHub.
// Use it anywhere something isn't hooked up, so every such note looks the same. Never fill the gap with made-up data.

import { CONNECT, CONNECTIONS_TAB, type Connection } from "./connections";
import { goTo } from "./goTo";
import type { KeyboardEvent } from "react";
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

/** The whole note is the link, with the keyboard too (#211): where to connect it, or the plan to build it. */
function follow(props: NotConnectedProps): (() => void) | null {
  if (props.kind === "connect") return () => goTo(CONNECTIONS_TAB);
  if (props.plan) {
    const plan = props.plan;
    return () => window.open(`${ISSUES}${plan}`, "_blank", "noreferrer");
  }
  return null;
}

export function NotConnected(props: NotConnectedProps) {
  const go = follow(props);
  // A note, and inside it, when there is somewhere to go, one link that is the whole message.
  const clickable = go
    ? {
        role: "link",
        tabIndex: 0,
        className: "not-connected-go",
        onClick: go,
        onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            go();
          }
        },
      }
    : {};
  if (props.kind === "build") {
    return (
      <div className="not-connected" role="note">
        <div {...clickable}>
          <b>Still to be built.</b> {props.what}{" "}
          <span>Nothing to connect yet{props.needs ? `; it will need ${props.needs}` : ""}.</span>{" "}
          {props.plan ? <span className="not-connected-cta">See the plan ›</span> : null}
        </div>
      </div>
    );
  }
  return (
    <div className="not-connected" role="note">
      <div {...clickable}>
        <b>Not connected yet.</b> {props.what}
        {props.needs.map((need) => (
          <span key={need} className="not-connected-how">
            {" "}
            <b>To connect it:</b> {CONNECT[need].how}.
          </span>
        ))}{" "}
        <span className="not-connected-cta">Open Connections ›</span>
      </div>
    </div>
  );
}

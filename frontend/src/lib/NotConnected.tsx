// What a screen shows in place of data it doesn't have yet. Two kinds, so nobody hunts for a switch that isn't there
// (issue 199):
// - "connect": the code is done and a person has to connect something. Says who does it and where, with a button.
// - "build": nobody can connect it yet. Says so.
// Use it anywhere something isn't hooked up, so every such note looks the same. Never fill the gap with made-up data.

import { mayFollow } from "./access";
import { CONNECT, CONNECTIONS_TAB, type Connection } from "./connections";
import { usesChannel } from "./features";
import { goTo } from "./goTo";
import type { KeyboardEvent } from "react";
import "./notConnected.css";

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
  const go = () => goTo(CONNECTIONS_TAB);
  // The whole note is the link, with the keyboard too (#211).
  const clickable = {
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
  };
  return (
    <div className="not-connected" role="note">
      <div {...(mayFollow(CONNECTIONS_TAB) ? clickable : {})}>
        <b>Not connected yet.</b> {props.what}
        {needs.map((need) => (
          <span key={need} className="not-connected-how">
            {" "}
            <b>To connect it:</b> {CONNECT[need].how}.
          </span>
        ))}{" "}
        {mayFollow(CONNECTIONS_TAB) ? <span className="not-connected-cta">Open Connections ›</span> : null}
      </div>
    </div>
  );
}

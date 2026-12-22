// What a screen shows in place of data it doesn't have yet: what will be there, and the connection it is waiting for.
// Use it anywhere something isn't connected, so every such note looks the same. Never fill the gap with made-up data.

import "./notConnected.css";

interface NotConnectedProps {
  /** A full sentence: "eBay auctions ending soon will show here." */
  what: string;
  /** "eBay Browse API, using CARDLOT's eBay keys". No full stop. */
  connection: string;
}

export function NotConnected({ what, connection }: NotConnectedProps) {
  return (
    <div className="not-connected" role="note">
      <b>Not connected yet.</b> {what} <span>Connection: {connection}.</span>
    </div>
  );
}

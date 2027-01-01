// CARDLOT's own keys at eBay and Plaid (#440), in their own part of the Connections page: only for whoever runs this
// CARDLOT. A business that uses someone else's never sees it.

import { useState } from "react";
import { CONNECTION_NAMES, type Connection } from "../../lib/connections";
import { can } from "../../lib/whoIsIn";
import { ErrorNote } from "../bookkeeping/ui";
import { useAction } from "../bookkeeping/useLoad";
import type { Guide } from "./ConnectionGuide";
import type { Opening } from "./ConnectionsTab";
import { removeOwnKeys, type ConnectionState } from "./connectionsApi";

const FROM: Partial<Record<Connection, string>> = { bank: "Plaid, for banks", ebay: "eBay" };

interface Props {
  rows: ConnectionState[];
  guides: Partial<Record<Connection, Guide>>;
  openGuide: (opening: Opening) => void;
  reload: () => void;
}

export function OwnKeysCard({ rows, guides, openGuide, reload }: Props) {
  const ours = rows.filter((row) => row.takes_keys);
  if (!can("connect") || ours.length === 0) return null;
  return (
    <section className="card connection-card" aria-label="CARDLOT's own keys">
      <h3>CARDLOT&apos;s own keys</h3>
      <p className="set-about">
        eBay and Plaid only answer a program they know. These keys say who CARDLOT is. You need them once, before you
        sign in to your shop or bank.
      </p>
      <ul className="connections-lines">
        {ours.map((row) => {
          const guide = guides[row.key];
          return guide ? (
            <OwnKeysLine key={row.key} row={row} open={() => openGuide({ guide })} reload={reload} />
          ) : null;
        })}
      </ul>
    </section>
  );
}

function OwnKeysLine({ row, open, reload }: { row: ConnectionState; open: () => void; reload: () => void }) {
  const [asking, setAsking] = useState(false);
  const { busy, error, run } = useAction();
  const where = row.from_settings ? "In the settings of the computer CARDLOT runs on. They keep working." : "Saved.";
  return (
    <li>
      <span className={`connection-sign connection-sign-${row.can_sign_in ? "connected" : "none"}`} aria-hidden="true">
        {row.can_sign_in ? "✓" : "○"}
      </span>
      <span className="connection-words">
        <b>{FROM[row.key]}.</b>{" "}
        {asking
          ? `Remove them? Then nobody can connect ${CONNECTION_NAMES[row.key].to} until they are entered again.`
          : row.can_sign_in
            ? where
            : "Not entered yet."}
        <ErrorNote text={error} />
      </span>
      {asking ? (
        <span className="guide-buttons">
          <button className="btn2" onClick={() => setAsking(false)}>
            Keep them
          </button>
          <button className="btn" disabled={busy} onClick={() => void run(() => removeOwnKeys(row.key), reload)}>
            Remove
          </button>
        </span>
      ) : (
        <span className="guide-buttons">
          <button className="btn2" onClick={open}>
            {row.can_sign_in ? "Change the keys" : "Enter the keys"}
          </button>
          {row.can_sign_in && !row.from_settings ? (
            <button className="btn2" onClick={() => setAsking(true)}>
              Remove
            </button>
          ) : null}
        </span>
      )}
    </li>
  );
}

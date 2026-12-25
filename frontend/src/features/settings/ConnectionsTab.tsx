// Settings › Connections (#211): every outside service, connected or not as the server knows it, what it's for, and
// where to connect it. Keys stay on the PC: there is no box to type one, and none is ever shown.

import { usesChannel } from "../../lib/features";
import { useLoad } from "../bookkeeping/useLoad";
import { CONNECT, CONNECTION_NAMES, type Connection } from "../../lib/connections";
import { goTo } from "../../lib/goTo";
import { loadConnections } from "./connectionsApi";

export function ConnectionsTab() {
  const loaded = useLoad(loadConnections);
  if (!loaded.data) return <section className="card">{loaded.error || "Loading…"}</section>;
  return (
    <section className="card set-section" aria-label="Connections">
      <h2 className="h2">Connections</h2>
      <p className="set-about">
        What CARDLOT connects to outside. The keys for each go on the PC that runs CARDLOT (docs/GO_LIVE.md); they are
        never typed or shown here.
      </p>
      {loaded.data
        .filter((row) => row.connected || usesChannel(row.key))
        .map((row) => {
          const key = row.key as Connection;
          const { name, what } = CONNECTION_NAMES[key];
          const { how, link } = CONNECT[key];
          const state = row.connected ? "Connected" : row.keys_on_pc ? "Ready to connect" : "Not connected";
          return (
            <div
              key={key}
              className="set-row"
              aria-label={name}
              style={{ padding: "8px 0", borderTop: "1px solid var(--line)" }}
            >
              <div>
                <b>{name}</b> · <span className={row.connected ? "" : "set-warning"}>{state}</span>
              </div>
              <div className="set-about">{what}</div>
              {row.connected ? null : (
                <div className="set-about">
                  To connect it: {how}.{" "}
                  {link ? (
                    <button className="btn2" onClick={() => goTo(link)}>
                      Go there
                    </button>
                  ) : null}
                </div>
              )}
            </div>
          );
        })}
    </section>
  );
}

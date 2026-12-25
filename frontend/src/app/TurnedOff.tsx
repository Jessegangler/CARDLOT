// In place of a page about something the business doesn't use (#492), reached by an old link or bookmark. What is still
// open there has to be finished, so the page opens all the same when asked.

import { can } from "../lib/whoIsIn";

export function TurnedOff(props: { openSettings: (tab: string) => void; openAnyway: () => void }) {
  const isOwner = can("business");
  return (
    <main className="page-main page-middle">
      <section className="card" style={{ display: "grid", gap: "12px", justifyItems: "start" }}>
        <h1 className="h2">This is turned off</h1>
        <div>
          Your business doesn't use this. Nothing was deleted
          {isOwner ? ": turn it on again under What we use." : ", and the owner can turn it on again."}
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
          {isOwner ? (
            <button className="btn" onClick={() => props.openSettings("business")}>
              Open Settings
            </button>
          ) : null}
          <button className="btn2" onClick={props.openAnyway}>
            Open it anyway
          </button>
        </div>
      </section>
    </main>
  );
}

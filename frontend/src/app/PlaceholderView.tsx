// Ported from the clickable mockup ("CARDLOT app: rough UI mockup").
// Placeholder for screens that are not designed yet.
// The view only renders; every value and handler comes from the view model (v).

import type { ViewProps } from "./types";

export function PlaceholderView({ v }: ViewProps) {
  return (
    <>
      <main style={{ padding: "48px 24px", maxWidth: "900px", margin: "0 auto" }}>
        <div className="card" style={{ padding: "32px" }}>
          <h1 className="h2">{v.otherTitle}</h1>
          <p style={{ fontSize: "15px", lineHeight: "1.6", color: "var(--muted2)" }}>{v.otherText}</p>
        </div>
      </main>
    </>
  );
}

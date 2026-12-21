// Ported from the clickable mockup ("CARDLOT app: rough UI mockup").
// Whatnot groundwork (no integration yet).
// The view only renders; every value and handler comes from the view model (v).

import type { ViewProps } from "../../app/types";

export function WhatnotTab(_props: ViewProps) {
  return (
    <>
      <div className="card" style={{ display: "grid", gap: "10px", maxWidth: "760px" }}>
        <div className="lbl">Whatnot: coming later</div>
        <div style={{ fontSize: "15px", lineHeight: "1.6" }}>
          For now, list on Whatnot by hand in the Whatnot app. Then open the card and set it to Listed with Assigned to:
          Whatnot, so inventory and the books stay right.
        </div>
        <div style={{ fontSize: "14px", lineHeight: "1.8", color: "var(--muted2)" }}>
          Ready for later:
          <br />✓ Every listing already saves which channel it is on
          <br />✓ The eBay draft fields (title, item specifics, photos, price) are the same ones Whatnot needs
          <br />○ Whatnot seller API access: to confirm
          <br />○ Fallback: export a Whatnot bulk-upload file
        </div>
        <div>
          <button className="btn2" disabled style={{ opacity: ".55", cursor: "not-allowed" }}>
            Export for Whatnot (later)
          </button>
        </div>
      </div>
    </>
  );
}

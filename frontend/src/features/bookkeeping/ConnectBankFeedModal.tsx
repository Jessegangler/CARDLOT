// Ported from the clickable mockup ("CARDLOT app: rough UI mockup").
// Connect a live bank feed (aggregator Link flow, mocked).
// The view only renders; every value and handler comes from the view model (v).

import type { ViewProps } from "../../app/types";

export function ConnectBankFeedModal({ v }: ViewProps) {
  return (
    <>
      <div
        style={{
          position: "fixed",
          inset: "0",
          background: "rgba(10,20,40,.45)",
          zIndex: "80",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "20px",
        }}
      >
        <div
          className="card dayPop"
          style={{ width: "440px", maxWidth: "100%", display: "grid", gap: "12px", fontSize: "13px" }}
        >
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <b style={{ fontSize: "16px" }}>{v.bkFeedStep}</b>
            <button className="btn2" onClick={v.bkFeedCancel} aria-label="Close">
              ✕
            </button>
          </div>
          {v.bkFs1 ? (
            <>
              <input className="in" defaultValue="Independent Bank" readOnly />
              <button className="btn2" style={{ textAlign: "left" }} onClick={v.bkFeedNext}>
                <b>Independent Bank</b>
                <span style={{ display: "block", fontSize: "12px", color: "var(--muted)" }}>Michigan</span>
              </button>
              <div style={{ fontSize: "12px", color: "var(--muted)" }}>
                A secure bank-data service connects the account. Read-only: it can see transactions, never move money.
              </div>
            </>
          ) : null}
          {v.bkFs2 ? (
            <>
              <div style={{ background: "var(--soft)", borderRadius: "4px", padding: "14px" }}>
                You sign in on Independent Bank's own secure page. CARDLOT never sees or stores your bank password.
              </div>
              <button className="btn" onClick={v.bkFeedNext}>
                Continue to Independent Bank
              </button>
            </>
          ) : null}
          {v.bkFs3 ? (
            <>
              <label
                style={{
                  display: "flex",
                  gap: "8px",
                  alignItems: "center",
                  border: "1px solid #1b6ac9",
                  borderRadius: "4px",
                  padding: "10px",
                }}
              >
                <input type="checkbox" defaultChecked />{" "}
                <span>
                  <b>Business checking</b>
                  <span style={{ display: "block", fontSize: "12px", color: "var(--muted)" }}>
                    Links to Business bank in CARDLOT
                  </span>
                </span>
              </label>
              <div style={{ fontSize: "12px", color: "var(--muted)" }}>
                New transactions come in by themselves and land in Reconcile. Lines already uploaded from CSV are
                skipped, never doubled.
              </div>
              <button className="btn" onClick={v.bkFeedDone}>
                Connect
              </button>
            </>
          ) : null}
        </div>
      </div>
    </>
  );
}

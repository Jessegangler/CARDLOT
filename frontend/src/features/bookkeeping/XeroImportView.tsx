// Ported from the clickable mockup ("CARDLOT app: rough UI mockup").
// Import from Xero: Journal Report, Account Transactions, Chart of Accounts, Trial Balance, bank CSV (B11 E).
// The view only renders; every value and handler comes from the view model (v).

import { Fragment } from "react";
import type { Item, ViewProps } from "../../app/types";
import { css } from "../../lib/css";

export function XeroImportView({ v }: ViewProps) {
  return (
    <>
      {/* BACKEND: see the parser notes in booksVals() ("Import from Xero"). Upload -> parse -> map accounts -> checks -> commit as locked journals, all or nothing. */}
      <section className="card" style={{ padding: "0" }}>
        <div className="acctHead" style={{ padding: "12px 14px" }}>
          <b>1. Upload your Xero exports</b>
          <span className="fc">B11 E</span>
        </div>
        <table>
          <thead>
            <tr>
              <th style={{ width: "24px" }}></th>
              <th>Export</th>
              <th>Where to get it in Xero</th>
              <th>What the app found</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {(v.bkXFiles ?? []).map((f: Item, fIndex: number) => (
              <Fragment key={fIndex}>
                <tr>
                  <td>
                    <b style={{ color: f.c }}>{f.i}</b>
                  </td>
                  <td>
                    <b>{f.l}</b>
                  </td>
                  <td style={{ color: "var(--muted)", fontSize: "12px" }}>{f.how}</td>
                  <td style={{ fontSize: "12px", color: f.c }}>{f.st}</td>
                  <td className="num">
                    <button className="btn2" onClick={f.go}>
                      {f.btn}
                    </button>
                  </td>
                </tr>
              </Fragment>
            ))}
          </tbody>
        </table>
        <div style={{ fontSize: "12px", color: "var(--muted)", padding: "8px 14px" }}>
          The Journal Report and Account Transactions figures come from your real Xero exports (Mar 1 to Dec 31, 2026).
        </div>
      </section>
      <section className="card" style={{ padding: "0" }}>
        <div className="acctHead" style={{ padding: "12px 14px" }}>
          <b>2. Match Xero accounts to CARDLOT accounts</b>
          <span className="fc">B9 B</span>
        </div>
        <div style={{ fontSize: "12px", color: "var(--muted)", padding: "0 14px 8px" }}>
          20 accounts match by code and name and come over as they are. These need a note:
        </div>
        <table>
          <thead>
            <tr>
              <th>Xero account</th>
              <th className="num">Lines</th>
              <th>Comes in as</th>
            </tr>
          </thead>
          <tbody>
            {(v.bkXMap ?? []).map((m: Item, mIndex: number) => (
              <Fragment key={mIndex}>
                <tr>
                  <td>
                    {m.l}
                    {m.need ? (
                      <>
                        <span className="acctStatus" style={{ background: "#fff3c4", color: "#6b4a00" }}>
                          Choose
                        </span>
                      </>
                    ) : null}
                  </td>
                  <td className="num">{m.n}</td>
                  <td>
                    <div style={{ display: "grid", gap: "4px" }}>
                      {(m.opts ?? []).map((o: Item, oIndex: number) => (
                        <Fragment key={oIndex}>
                          <button onClick={o.go} style={css(o.style)}>
                            {o.o}
                            <span style={{ display: "block", fontSize: "11px", color: "var(--muted)" }}>{o.why}</span>
                          </button>
                        </Fragment>
                      ))}
                    </div>
                  </td>
                </tr>
              </Fragment>
            ))}
          </tbody>
        </table>
      </section>
      <section className="card">
        <div className="acctHead">
          <b>3. Check and import</b>
          <span className="fc">B11 E</span>
        </div>
        <div style={{ display: "grid", gap: "3px", margin: "8px 0 12px" }}>
          {(v.bkXChecks ?? []).map((c: Item, cIndex: number) => (
            <Fragment key={cIndex}>
              <div style={{ fontSize: "13px" }}>
                <b style={{ color: c.c, display: "inline-block", width: "16px" }}>{c.i}</b>
                {c.t}
              </div>
            </Fragment>
          ))}
        </div>
        {v.bkXNotDone ? (
          <>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "8px",
                flexWrap: "wrap",
              }}
            >
              <span style={{ fontSize: "12px", color: "var(--muted)" }}>
                Everything comes in as locked journals with their Xero Journal IDs. Nothing is half imported.
              </span>
              <button className="btn" onClick={v.bkXImport}>
                Import 233 journals
              </button>
            </div>
          </>
        ) : null}
        {v.bkXDone ? (
          <>
            <div className="acctWarn" style={{ background: "#e3f4ea", borderColor: "#9fd3b6", color: "#13623f" }}>
              {"✓ Imported 233 journals and 966 lines as locked history. "}
              <button className="acctLink" onClick={v.bkXOpenJr}>
                Open the Journal Report
              </button>
            </div>
          </>
        ) : null}
      </section>
    </>
  );
}

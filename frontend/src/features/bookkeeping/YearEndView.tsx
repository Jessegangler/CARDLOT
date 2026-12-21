// Ported from the clickable mockup ("CARDLOT app: rough UI mockup").
// Year-end package for Schultz Tax (B8 C, B11 D).
// The view only renders; every value and handler comes from the view model (v).

import { Fragment } from "react";
import type { Item, ViewProps } from "../../app/types";

export function YearEndView({ v }: ViewProps) {
  return (
    <>
      {/* BACKEND: POST /year-end/2026/build (role=Jesse; the real build requires December locked). Every report from locked books, xlsx + pdf, Xero layouts,
     zipped as 'CARDLOT Year-End 2026.zip' with the 6 folders below (B11 D). Accountant login = read-only role for Schultz Tax. */}
      <section className="card" style={{ padding: "0" }}>
        <div className="acctHead" style={{ padding: "12px 14px" }}>
          <b>Year-end steps for 2026</b>
          <span className="fc">B8 C · B11 D</span>
        </div>
        <table>
          <thead>
            <tr>
              <th style={{ width: "30px" }}>#</th>
              <th>Step</th>
              <th>When</th>
              <th>Flowchart</th>
            </tr>
          </thead>
          <tbody>
            {(v.bkYeSteps ?? []).map((t: Item, tIndex: number) => (
              <Fragment key={tIndex}>
                <tr>
                  <td>
                    <b>{t.n}</b>
                  </td>
                  <td>{t.t}</td>
                  <td style={{ color: "var(--muted)" }}>{t.w}</td>
                  <td>
                    <span className="fc">{t.fc}</span>
                  </td>
                </tr>
              </Fragment>
            ))}
          </tbody>
        </table>
      </section>
      <section className="card" style={{ display: "grid", gap: "10px" }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "8px",
          }}
        >
          <div>
            <b>Year-end package for Schultz Tax</b>
            <div style={{ fontSize: "12px", color: "#9a5b00" }}>
              December is not locked yet, so this builds a preview.
            </div>
          </div>
          {v.bkYeNot ? (
            <>
              <button className="btn" onClick={v.bkYeBuild}>
                Build package
              </button>
            </>
          ) : null}
          {v.bkYeBuilt ? (
            <>
              <button className="btn" onClick={v.bkSend}>
                Send to Schultz Tax
              </button>
            </>
          ) : null}
        </div>
        {v.bkYeBuilt ? (
          <>
            <div style={{ fontSize: "13px" }}>
              📦 CARDLOT Year-End 2026.zip · every report as Excel and PDF with Xero's titles and columns, plus a
              one-page summary by tax line
            </div>
            <table>
              <tbody>
                {(v.bkFolders ?? []).map((f: Item, fIndex: number) => (
                  <Fragment key={fIndex}>
                    <tr>
                      <td>
                        <button className="acctLink" onClick={f.go}>
                          {"📁 "}
                          {f.t} {f.arrow}
                        </button>
                        {f.open ? (
                          <>
                            <div style={{ fontSize: "12px", color: "var(--muted2)", padding: "4px 0 0 22px" }}>
                              {f.c}
                            </div>
                          </>
                        ) : null}
                      </td>
                    </tr>
                  </Fragment>
                ))}
              </tbody>
            </table>
          </>
        ) : null}
      </section>
      <section className="card" style={{ fontSize: "13px", lineHeight: "1.5" }}>
        <b>Advisor access</b> <span className="fc">B11 B</span>
        <div style={{ color: "var(--muted2)" }}>
          Schultz Tax gets a read-only login: every report and transaction, nothing they can change. Before the first
          package, ask them once what else they want and confirm the tax line on each account.
        </div>
      </section>
    </>
  );
}

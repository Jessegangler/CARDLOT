// Ported from the clickable mockup ("CARDLOT app: rough UI mockup").
// Chart of accounts in Xero's layout (B9 B).
// The view only renders; every value and handler comes from the view model (v).

import { Fragment } from "react";
import type { Item, ViewProps } from "../../app/types";
import { css } from "../../lib/css";

export function ChartOfAccountsView({ v }: ViewProps) {
  return (
    <>
      {/* BACKEND: see the chart-of-accounts notes in booksVals(). 124 rows and YTD come from the real Xero export and Journal Report. */}
      <div style={{ display: "flex", justifyContent: "flex-end", gap: "6px", flexWrap: "wrap", marginTop: "-44px" }}>
        <button className="btn" onClick={v.bkCoaOpenAdd}>
          + Add Account
        </button>
        <button className="btn2" onClick={v.bkCoaOpenBank}>
          + Add Bank Account
        </button>
        <button className="btn2" onClick={v.bkCoaPrint}>
          Print PDF
        </button>
        <button className="btn2" onClick={v.bkCoaImport}>
          Import
        </button>
        <button className="btn2" onClick={v.bkCoaExport}>
          Export
        </button>
      </div>
      {v.bkCoaAdd ? (
        <>
          <section className="card" style={{ display: "grid", gap: "10px", border: "1px solid #1b6ac9" }}>
            <b>{v.bkCoaAddTitle}</b>
            <div style={{ display: "grid", gridTemplateColumns: "120px minmax(0, 1fr)", gap: "8px" }}>
              <label style={{ fontSize: "12px", fontWeight: "600" }}>
                Code
                <input className="in" value={v.bkNf.code ?? ""} onChange={v.bkNfCode} placeholder="6175" />
              </label>
              <label style={{ fontSize: "12px", fontWeight: "600" }}>
                Name
                <input
                  className="in"
                  value={v.bkNf.name ?? ""}
                  onChange={v.bkNfName}
                  placeholder="Card show supplies"
                />
              </label>
            </div>
            {v.bkCoaAddBank ? (
              <>
                <div style={{ fontSize: "12px", color: "var(--muted)" }}>
                  Bank accounts get a feed: statement uploads now, a live link later (B7 A). Account numbers are never
                  stored.
                </div>
              </>
            ) : null}
            <div>
              <div style={{ fontSize: "12px", fontWeight: "600", marginBottom: "4px" }}>Account type</div>
              <div style={{ display: "flex", gap: "4px", flexWrap: "wrap" }}>
                {(v.bkNfTypes ?? []).map((t: Item, tIndex: number) => (
                  <Fragment key={tIndex}>
                    <button onClick={t.go} style={css(t.style)}>
                      {t.l}
                    </button>
                  </Fragment>
                ))}
              </div>
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: "6px" }}>
              <button className="btn2" onClick={v.bkCoaOpenAdd}>
                Cancel
              </button>
              <button className="btn" onClick={v.bkNfSave}>
                Save
              </button>
            </div>
          </section>
        </>
      ) : null}
      {v.bkCoaSel ? (
        <>
          <section className="card" style={{ display: "grid", gap: "8px", border: "1px solid #1b6ac9" }}>
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <b>
                {"Edit account "}
                {v.bkCoaSelA.c}
              </b>
              <button className="btn2" onClick={v.bkCoaClose} aria-label="Close">
                ✕
              </button>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) 180px 180px", gap: "8px" }}>
              <label style={{ fontSize: "12px", fontWeight: "600" }}>
                Name
                <input className="in" value={v.bkCoaSelA.n ?? ""} onChange={v.bkCoaRename} />
              </label>
              <label style={{ fontSize: "12px", fontWeight: "600" }}>
                Account type
                <input className="in" defaultValue={v.bkCoaSelA.t} readOnly />
              </label>
              <label style={{ fontSize: "12px", fontWeight: "600" }}>
                Tax
                <input className="in" defaultValue={v.bkCoaSelA.tax} readOnly />
              </label>
            </div>
            <div style={{ fontSize: "12px", color: "var(--muted)" }}>{v.bkCoaSelA.d}</div>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                fontSize: "12px",
                color: "var(--muted)",
              }}
            >
              <span>{v.bkCoaSelA.used}</span>
              <button className="btn2" onClick={v.bkCoaArch}>
                {v.bkCoaSelA.archL}
              </button>
            </div>
          </section>
        </>
      ) : null}
      <section className="card" style={{ padding: "0" }}>
        <div className="coaTabs">
          {(v.bkCoaGrps ?? []).map((g: Item, gIndex: number) => (
            <Fragment key={gIndex}>
              <button className={g.cls} onClick={g.go}>
                {g.l}
              </button>
            </Fragment>
          ))}
        </div>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "8px",
            flexWrap: "wrap",
            padding: "10px 12px",
            borderBottom: "1px solid var(--line)",
          }}
        >
          <div style={{ display: "flex", gap: "6px", alignItems: "center" }}>
            <button className="btn2" onClick={v.bkCoaDelSel}>
              Delete
            </button>
            <button className="btn2" onClick={v.bkCoaArchSel}>
              {v.bkCoaArchLabel}
            </button>
            <button className="btn2" onClick={v.bkCoaTaxSel}>
              Change Tax Rate
            </button>
            <span style={{ fontSize: "12px", color: "var(--muted)" }}>{v.bkCoaNChk}</span>
          </div>
          <input
            className="in"
            style={{ minHeight: "32px", padding: "6px 10px", width: "240px" }}
            value={v.bkCoaQ ?? ""}
            onChange={v.bkCoaSetQ}
            placeholder="Search"
          />
        </div>
        <div style={{ overflowX: "auto" }}>
          <table>
            <thead>
              <tr>
                <th style={{ width: "28px" }}></th>
                <th style={{ width: "70px" }}>Code</th>
                <th>Name</th>
                <th>Type</th>
                <th>Tax Rate</th>
                <th className="num">YTD</th>
              </tr>
            </thead>
            <tbody>
              {(v.bkCoaRows ?? []).map((a: Item, aIndex: number) => (
                <Fragment key={aIndex}>
                  <tr style={{ background: a.bg }}>
                    <td>
                      <input type="checkbox" checked={!!a.ck} aria-label="Select account" onChange={a.tog} />
                    </td>
                    <td>{a.c}</td>
                    <td>
                      <button className="acctLink" onClick={a.open}>
                        {a.n}
                      </button>
                      {a.hasD ? (
                        <>
                          <div style={{ fontSize: "11px", color: "var(--muted)" }}>{a.d}</div>
                        </>
                      ) : null}
                      {a.hasNote ? (
                        <>
                          <div style={{ fontSize: "11px", color: "#8a5a00" }}>{a.note}</div>
                        </>
                      ) : null}
                    </td>
                    <td>{a.t}</td>
                    <td style={{ color: "var(--muted2)" }}>{a.tax}</td>
                    <td className="num">{a.ytd}</td>
                  </tr>
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
        <div style={{ fontSize: "12px", color: "var(--muted)", padding: "8px 12px" }}>
          {v.bkCoaCount}
          {" · YTD from your real Xero Journal Report"}
        </div>
      </section>
    </>
  );
}

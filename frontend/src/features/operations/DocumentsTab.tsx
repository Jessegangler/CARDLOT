// Ported from the clickable mockup ("CARDLOT app: rough UI mockup").
// Documents vault: folders, search, upload.
// The view only renders; every value and handler comes from the view model (v).

import { Fragment } from "react";
import type { Item, ViewProps } from "../../app/types";

export function DocumentsTab({ v }: ViewProps) {
  return (
    <>
      <div style={{ display: "grid", gridTemplateColumns: "220px minmax(0, 1fr)", gap: "14px", alignItems: "start" }}>
        <div className="card" style={{ padding: "8px" }}>
          {(v.opsFolders ?? []).map((f: Item, fIndex: number) => (
            <Fragment key={fIndex}>
              <button className={f.cls} onClick={f.go} style={{ display: "flex", justifyContent: "space-between" }}>
                <span>
                  {f.i} {f.l}
                </span>
                <span style={{ color: "var(--muted)" }}>{f.n}</span>
              </button>
            </Fragment>
          ))}
        </div>
        <div className="card" style={{ padding: "0", overflow: "hidden" }}>
          <div
            style={{
              padding: "12px 14px",
              display: "flex",
              gap: "10px",
              alignItems: "center",
              flexWrap: "wrap",
              borderBottom: "1px solid var(--line)",
            }}
          >
            <b style={{ flex: "1" }}>{v.opsFolderName}</b>
            <input
              className="in"
              style={{ maxWidth: "260px" }}
              value={v.opsQ ?? ""}
              onChange={v.opsSetQ}
              placeholder="Search files"
            />
            <button className="btn2" onClick={v.openExpense}>
              + New expense
            </button>
            <button className="btn2" onClick={v.openPartnerMoney}>
              Partner money
            </button>
            <button className="btn" onClick={v.opsUpload}>
              Upload
            </button>
          </div>
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Folder</th>
                <th>Added by</th>
                <th>Date</th>
                <th>Size</th>
              </tr>
            </thead>
            <tbody>
              {(v.opsFiles ?? []).map((d: Item, dIndex: number) => (
                <Fragment key={dIndex}>
                  <tr className="tr" onClick={d.open}>
                    <td style={{ fontSize: "13px" }}>
                      {"📄 "}
                      {d.name}
                    </td>
                    <td style={{ fontSize: "13px" }}>{d.folder}</td>
                    <td style={{ fontSize: "13px" }}>{d.by}</td>
                    <td style={{ fontSize: "13px", whiteSpace: "nowrap" }}>{d.at}</td>
                    <td style={{ fontSize: "13px", color: "var(--muted)" }}>{d.size}</td>
                  </tr>
                </Fragment>
              ))}
            </tbody>
          </table>
          {v.opsNone ? (
            <>
              <div style={{ padding: "24px", textAlign: "center", color: "var(--muted)" }}>No files match.</div>
            </>
          ) : null}
        </div>
      </div>
      <div style={{ fontSize: "12px", color: "var(--muted)" }}>
        Mock file names only. Real files stay private and are never shared outside CARDLOT.
      </div>
    </>
  );
}

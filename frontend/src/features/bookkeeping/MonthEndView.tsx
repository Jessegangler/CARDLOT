// Ported from the clickable mockup ("CARDLOT app: rough UI mockup").
// Month end: live checks and lock; quarterly Michigan sales tax (B8 A, B8 B).
// The view only renders; every value and handler comes from the view model (v).

import { Fragment } from "react";
import type { Item, ViewProps } from "../../app/types";

export function MonthEndView({ v }: ViewProps) {
  return (
    <>
      {/* BACKEND: GET /periods/2026-12/close-checks -> each check computed live (B8 A). POST /periods/2026-12/lock (role=Jesse, all checks green). Unlock needs a reason in audit_log. */}
      <section className="card" style={{ padding: "0" }}>
        <div className="acctHead" style={{ padding: "12px 14px", alignItems: "center" }}>
          <div>
            <b>December 2026</b>
            <div style={{ fontSize: "12px", color: "var(--muted)" }}>
              Lock date: November 30, 2026 (locked Dec 4 by Jesse)
            </div>
          </div>
          <span style={{ display: "flex", gap: "6px", alignItems: "center" }}>
            <span className="fc">B8 A</span>
            <button className={v.bkLockCls} onClick={v.bkLock}>
              {v.bkLockLabel}
            </button>
          </span>
        </div>
        <table>
          <thead>
            <tr>
              <th style={{ width: "30px" }}></th>
              <th>Check</th>
              <th>Status</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {(v.bkMe ?? []).map((m: Item, mIndex: number) => (
              <Fragment key={mIndex}>
                <tr>
                  <td>
                    <b style={{ color: m.c }}>{m.i}</b>
                  </td>
                  <td>
                    <b>{m.t}</b>
                    <div style={{ fontSize: "12px", color: "var(--muted)" }}>{m.h}</div>
                  </td>
                  <td>{m.s}</td>
                  <td className="num">
                    {m.hasBtn ? (
                      <>
                        <button className="acctLink" onClick={m.go}>
                          {m.btn}
                        </button>
                      </>
                    ) : null}
                  </td>
                </tr>
              </Fragment>
            ))}
          </tbody>
        </table>
      </section>
      {/* BACKEND: GET /tax/quarters/2026-Q4 -> sales where channel in (direct, in person) and buyer_state=MI (B8 B). eBay and Whatnot excluded (marketplace collects). */}
      <section className="card" style={{ padding: "0" }}>
        <div className="acctHead" style={{ padding: "12px 14px" }}>
          <b>Michigan sales tax · Q4 2026</b>
          <span className="fc">B8 B</span>
        </div>
        <table>
          <tbody>
            <tr>
              <td>Taxable Michigan sales (direct and in person)</td>
              <td className="num">$640.00</td>
            </tr>
            <tr>
              <td>Tax collected at 6% (account 2230)</td>
              <td className="num">$38.40</td>
            </tr>
            <tr>
              <td>Left out: eBay and Whatnot (they collect)</td>
              <td className="num">$3,986.10</td>
            </tr>
            <tr>
              <td>Due date</td>
              <td className="num">Still to look up</td>
            </tr>
          </tbody>
        </table>
        <div style={{ fontSize: "12px", color: "var(--muted)", padding: "10px 14px" }}>
          Jesse files on the Treasury site from these figures. Paying it posts debit 2230, credit bank, and matches in
          the feed.
        </div>
      </section>
    </>
  );
}

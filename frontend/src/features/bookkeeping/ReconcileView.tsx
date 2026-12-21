// Ported from the clickable mockup ("CARDLOT app: rough UI mockup").
// Reconcile: statement lines, suggested matches, "What is this?" and bank rules (B7, B11 A2).
// The view only renders; every value and handler comes from the view model (v).

import { Fragment } from "react";
import type { Item, ViewProps } from "../../app/types";
import { css } from "../../lib/css";

export function ReconcileView({ v }: ViewProps) {
  return (
    <>
      {/* BACKEND: GET /accounts/:id/reconcile -> statement balance, book balance, unmatched feed_lines (B7 C). Difference must be 0 to close the month. */}
      <section
        className="card"
        style={{
          display: "flex",
          gap: "20px",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "10px 14px",
        }}
      >
        <div style={{ display: "flex", gap: "2px" }}>
          <button className="acctSub acctSubOn">Reconcile ({v.bkUnrecN})</button>
          <button className="acctSub">Cash coding</button>
          <button className="acctSub">Bank statements</button>
          <button className="acctSub">Account transactions</button>
        </div>
        <div style={{ display: "flex", gap: "20px", fontSize: "13px", flexWrap: "wrap", alignItems: "center" }}>
          <span>
            {"Statement balance "}
            <b>{v.bkStmt}</b>
          </span>
          <span>
            {"Balance in CARDLOT "}
            <b>{v.bkBooks}</b>
          </span>
          <span>
            {"Difference "}
            <b style={{ color: v.bkDiffC }}>{v.bkDiff}</b>
          </span>
          <span className="fc">B7 C</span>
        </div>
      </section>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "8px",
          fontSize: "13px",
        }}
      >
        <span style={{ color: "var(--muted)" }}>
          <span style={{ color: v.bkFeedDot }}>●</span> {v.bkFeedStatus}{" "}
          {v.bkFeedOff ? (
            <>
              <button className="acctLink" onClick={v.bkFeedStart}>
                Connect
              </button>
            </>
          ) : null}
          <br />
          <span className="sbTag">
            <span className="sbAv"></span>
            {" Sabo"}
          </span>
          {
            " suggests matches by payout ID, same amount within 3 days, saved rule, or own-account transfer. You click OK "
          }
          <span className="fc">B7 B</span>
        </span>{" "}
        <span style={{ display: "flex", gap: "6px" }}>
          <button className="btn2" onClick={v.bkUpload}>
            Import a statement
          </button>
          {/* BACKEND: POST /feed-lines/approve-matched */}
          <button className="btn" onClick={v.bkApproveAll}>
            OK all matched ({v.bkSugCount})
          </button>
        </span>
      </div>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "minmax(0, 1fr) 110px minmax(0, 1fr)",
          gap: "0 10px",
          fontSize: "12px",
          color: "var(--muted)",
          fontWeight: "600",
          padding: "0 2px",
        }}
      >
        <span>Review your bank statement lines…</span>
        <span></span>
        <span>…then match with your transactions in CARDLOT</span>
      </div>
      {/* BACKEND: GET /feed-lines?account=bank&status!=Reconciled. Bank CSV columns: Date, Description, Amount (B7 D). Duplicates = same date+description+amount+balance. */}
      {(v.bkFeedRows ?? []).map((l: Item, lIndex: number) => (
        <Fragment key={lIndex}>
          <div className="recRow" style={{ opacity: l.op }}>
            <div className="recSide" style={{ background: l.on }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: "8px" }}>
                <span>{l.date}</span>
                <span style={{ display: "flex", gap: "18px" }}>
                  <span className="num" style={{ minWidth: "70px" }}>
                    {l.spent}
                  </span>
                  <span className="num" style={{ minWidth: "70px" }}>
                    {l.recv}
                  </span>
                </span>
              </div>
              <div style={{ fontFamily: "monospace", fontSize: "12px", marginTop: "2px" }}>
                {l.text}
                {l.isNewFeed ? (
                  <>
                    <span
                      className="acctStatus"
                      style={{ background: "#e3f0ff", color: "#1b5fb4", fontFamily: "Inter" }}
                    >
                      New from bank feed
                    </span>
                  </>
                ) : null}
              </div>
              <div
                style={{
                  display: "flex",
                  justifyContent: "flex-end",
                  gap: "18px",
                  fontSize: "11px",
                  color: "var(--muted)",
                }}
              >
                <span style={{ minWidth: "70px", textAlign: "right" }}>Spent</span>
                <span style={{ minWidth: "70px", textAlign: "right" }}>Received</span>
              </div>
            </div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "center" }}>
              {l.confirm ? (
                <>
                  <button className="recOk" onClick={l.doConfirm}>
                    OK
                  </button>
                </>
              ) : null}
              {l.payBtn ? (
                <>
                  <button className="btn2" onClick={l.doPay} style={{ fontSize: "12px" }}>
                    Review payout
                  </button>
                </>
              ) : null}
              {l.isRec ? (
                <>
                  <span style={{ color: "#13795b", fontWeight: "700" }}>✓</span>
                </>
              ) : null}
            </div>
            <div className="recSide" style={{ background: l.mbg, paddingTop: "0" }}>
              <div className="recTabs">
                <span className={l.tM}>Match</span>
                <button className={l.tC} onClick={l.doWhat}>
                  Create
                </button>
                <span className="recT">Transfer</span>
                <span className="recT">Discuss</span>
              </div>
              <div style={{ fontWeight: "600", color: l.sc }}>
                {l.st}
                {l.sabo ? (
                  <>
                    <span className="sbTag">
                      <span className="sbAv"></span>
                      {" Sabo match"}
                    </span>
                  </>
                ) : null}
              </div>
              <div style={{ fontSize: "12px", color: "var(--muted)" }}>{l.how}</div>
              {l.whatBtn ? (
                <>
                  <div style={{ display: "flex", gap: "12px", marginTop: "6px", fontSize: "12px" }}>
                    <button className="acctLink" onClick={l.doWhat}>
                      What is this? Pick the event and create it
                    </button>
                  </div>
                </>
              ) : null}
            </div>
          </div>
        </Fragment>
      ))}
      {/* BACKEND ("What is this?", B11 A2): fixed list of CARDLOT's own events. Picking one opens that event's form prefilled from the line (date, amount, account,
     payout ID / order number parsed from text). OK = POST /events/:type (+COGS if cards sold) and reconcile the line.
     "Remember" = POST /rules { match pattern, event, detail } used as a suggestion next time. Manual journal is role=Jesse only. */}
      {v.bkWhat ? (
        <>
          <section
            className="card bkWhatPanel"
            style={{ border: "1px solid #1b6ac9", display: "grid", gap: "12px", scrollMarginTop: "16px" }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "8px" }}>
              <div>
                <div style={{ fontSize: "12px", color: "var(--muted)" }}>What is this?</div>
                <div style={{ font: "600 16px Inter" }}>
                  {v.bkWl.date}
                  {" · "}
                  {v.bkWl.text}
                  {" · "}
                  {v.bkWl.amt}
                </div>
              </div>
              <div style={{ display: "flex", gap: "6px", alignItems: "center" }}>
                <span className="fc">B11 A2</span>
                <button className="btn2" onClick={v.bkWhatClose} aria-label="Close">
                  ✕
                </button>
              </div>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))", gap: "6px" }}>
              {(v.bkEvs ?? []).map((e: Item, eIndex: number) => (
                <Fragment key={eIndex}>
                  <button onClick={e.go} style={css(e.style)}>
                    <span style={{ display: "flex", justifyContent: "space-between", gap: "4px" }}>
                      <b style={{ fontSize: "12px" }}>{e.l}</b>
                      <span className="fc">{e.fc}</span>
                    </span>
                    <span style={{ display: "block", fontSize: "11px", color: "var(--muted)", marginTop: "2px" }}>
                      {e.sub}
                    </span>
                    {e.likely ? (
                      <>
                        <span className="sbTag" style={{ marginTop: "3px" }}>
                          <span className="sbAv"></span>
                          {" Sabo suggests"}
                        </span>
                      </>
                    ) : null}
                  </button>
                </Fragment>
              ))}
            </div>
            {v.bkEvOn ? (
              <>
                <div style={{ borderTop: "1px solid var(--line)", paddingTop: "12px", display: "grid", gap: "10px" }}>
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <b>{v.bkEv.l}</b>
                    <span className="fc">{v.bkEv.fc}</span>
                  </div>
                  <div className="sbBar">
                    <span className="sbAv sbAvM"></span>
                    <div style={{ flex: "1" }}>
                      Sabo filled the date, amount and accounts from the bank line. Check them before you approve.
                    </div>
                  </div>
                  <div className="acctFields sbFill" style={{ padding: "6px 8px" }}>
                    <div>
                      <span>Date</span>
                      {v.bkWl.date}
                    </div>
                    <div>
                      <span>Amount</span>
                      {v.bkWl.amt}
                    </div>
                    <div>
                      <span>Bank line</span>
                      {v.bkWl.text}
                    </div>
                  </div>
                  <div>
                    <div style={{ fontSize: "12px", fontWeight: "600", marginBottom: "4px" }}>Which one</div>
                    <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                      {(v.bkDets ?? []).map((d: Item, dIndex: number) => (
                        <Fragment key={dIndex}>
                          <button onClick={d.go} style={css(d.style)}>
                            {d.l}
                          </button>
                        </Fragment>
                      ))}
                    </div>
                  </div>
                  <div style={{ fontSize: "12px", color: "var(--muted2)" }}>
                    <span className="sbTag">
                      <span className="sbAv"></span>
                      {" Sabo-filled"}
                    </span>
                    {" Posts: "}
                    {v.bkEv.fill}
                  </div>
                  <label style={{ fontSize: "12px", fontWeight: "600" }}>
                    Note
                    <input className="in" value={v.bkMemo ?? ""} onChange={v.bkSetMemo} placeholder="Optional" />
                  </label>{" "}
                  <label style={{ display: "flex", gap: "8px", alignItems: "center", fontSize: "13px" }}>
                    <input type="checkbox" checked={!!v.bkRule} onChange={v.bkToggleRule} />
                    {' Create a rule: suggest this next time a line like "'}
                    {v.bkWl.text}" comes in
                  </label>
                  <div style={{ display: "flex", justifyContent: "flex-end", gap: "6px" }}>
                    <button className="btn2" onClick={v.bkWhatClose}>
                      Cancel
                    </button>
                    <button className="btn" onClick={v.bkEvApprove}>
                      {v.bkEvApproveLabel}
                    </button>
                  </div>
                </div>
              </>
            ) : null}
          </section>
        </>
      ) : null}
      {/* BACKEND: GET /rules (saved matching rules, B7 B) */}
      <section className="card" style={{ padding: "0" }}>
        <div className="acctHead" style={{ padding: "12px 14px" }}>
          <b>Bank rules</b>
          <span className="fc">B7 B</span>
        </div>
        <table>
          <thead>
            <tr>
              <th>When the bank line contains</th>
              <th>Code it as</th>
              <th>Made by</th>
            </tr>
          </thead>
          <tbody>
            {(v.bkRules ?? []).map((r: Item, rIndex: number) => (
              <Fragment key={rIndex}>
                <tr>
                  <td style={{ fontFamily: "monospace" }}>{r.t}</td>
                  <td>{r.a}</td>
                  <td style={{ color: "var(--muted)" }}>{r.w}</td>
                </tr>
              </Fragment>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}

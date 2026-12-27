// Inventory dashboard: stock, listings, sales, aging and lot returns from the cards and sales on record
// (GET /api/inventory/summary). The wording and bar sizes come from summaryLogic.ts.

import { uses } from "../../../lib/features";
import type { ViewProps } from "../../../app/types";
import { ErrorText } from "../../../lib/ErrorText";
import { can } from "../../../lib/whoIsIn";
import { useLoad } from "../../bookkeeping/useLoad";
import { dayLabel } from "../../performance/dateRange";
import { EmptyDatabase } from "../../performance/MissingNote";
import "../../performance/performance.css";
import { cardLink, useCardSaved } from "../cards/cardLink";
import { loadInventorySummary, type InventorySummary } from "./summaryApi";
import { ageBars, attentionRows, bestAndWorstLots, sportBars, tiles } from "./summaryLogic";

export function InventoryDashboard({ v }: ViewProps) {
  const summary = useLoad(loadInventorySummary);
  useCardSaved(summary.reload);
  return (
    <>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "12px",
        }}
      >
        <h1 className="h2">Inventory dashboard</h1>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          {uses("whatnot") ? (
            <button className="btn2" onClick={v.openWhatnot}>
              {can("sell") ? "Build Whatnot show list" : "See the Whatnot show being planned"}
            </button>
          ) : null}
        </div>
      </div>
      {summary.error ? (
        <div role="alert" className="purchase-error">
          <ErrorText text={summary.error} />
        </div>
      ) : null}
      {summary.loading && !summary.data ? <div className="lbl">Loading…</div> : null}
      {summary.data && summary.data.recently_added.length === 0 ? <EmptyDatabase openBooks={v.openBooks} /> : null}
      {summary.data ? (
        <Figures
          summary={summary.data}
          openTab={v.openInventory}
          openStream={() => v.openEvents("whatnot")}
          goLots={v.goLots}
        />
      ) : null}
    </>
  );
}

interface FiguresProps {
  summary: InventorySummary;
  openTab: (tab: string) => void;
  openStream: () => void;
  goLots: () => void;
}

function Figures({ summary, openTab, openStream, goLots }: FiguresProps) {
  const sports = sportBars(summary);
  const noSports = sports.length > 0 && (summary.stock_by_sport ?? []).every(({ sport }) => !sport);
  const lots = bestAndWorstLots(summary);
  const show = summary.next_show;
  return (
    <>
      {show ? (
        <section className="card dashboard-show" aria-label="Whatnot show">
          <div>
            <div className="lbl">Whatnot show</div>
            <b>{show.name}</b>
            {" · "}
            {dayLabel(show.show_date)}
            {" · "}
            {show.cards} {show.cards === 1 ? "card" : "cards"}
          </div>
          <button className="btn" onClick={openStream}>
            Open the stream page
          </button>
        </section>
      ) : null}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: "12px" }}>
        {tiles(summary).map((tile) => (
          <div key={tile.label} className="card" style={{ padding: "14px" }}>
            <div style={{ fontSize: "12px", color: "var(--muted)", fontWeight: "600" }}>{tile.label}</div>
            <div
              style={{
                font: "400 34px 'Bebas Neue', Impact, sans-serif",
                lineHeight: "1.1",
                color: "var(--ink)",
                marginTop: "4px",
              }}
            >
              {tile.value}
            </div>
            <div style={{ fontSize: "12px", color: "var(--muted)" }}>{tile.note}</div>
          </div>
        ))}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: "18px" }}>
        <section className="card">
          <div className="lbl">Needs attention</div>
          {attentionRows(summary).map((row) => (
            <button
              key={row.label}
              className="sp"
              onClick={() => openTab(row.tab)}
              style={{ display: "flex", justifyContent: "space-between", gap: "10px" }}
            >
              <span>{row.label}</span>
              <span className="chip" style={{ background: "#fdecd3", color: "#8a4b00" }}>
                {row.count}
              </span>
            </button>
          ))}
        </section>
        <section className="card">
          <div className="lbl">Stock by age</div>
          <div style={{ display: "flex", alignItems: "flex-end", gap: "14px", height: "160px", marginTop: "14px" }}>
            {ageBars(summary).map((age) => (
              <div
                key={age.label}
                style={{ flex: "1", display: "flex", flexDirection: "column", alignItems: "center", gap: "6px" }}
              >
                <div style={{ fontSize: "12px", fontWeight: "600" }}>{age.cards}</div>
                <div
                  style={{ width: "100%", background: "#1f4fd1", borderRadius: "6px 6px 0 0", height: age.height }}
                ></div>
                <div style={{ fontSize: "12px", color: "var(--muted)" }}>{age.label}</div>
              </div>
            ))}
          </div>
          <div className="lbl" style={{ marginTop: "18px" }} hidden={!summary.stock_by_sport}>
            Stock by sport
          </div>
          {summary.stock_by_sport?.length === 0 ? <div className="card-table-count">No cards in stock yet.</div> : null}
          {noSports ? (
            <div className="card-table-count">
              Requires a sport on the cards. The sheet’s Sport column is blank; set it on Card details.
            </div>
          ) : null}
          {(noSports ? [] : sports).map((sport) => (
            <div
              key={sport.label}
              style={{ display: "flex", alignItems: "center", gap: "10px", marginTop: "8px", fontSize: "13px" }}
            >
              <span style={{ width: "90px" }}>{sport.label}</span>
              <div style={{ flex: "1", background: "var(--track)", borderRadius: "4px", height: "12px" }}>
                <div style={{ background: "#d7263d", height: "12px", borderRadius: "4px", width: sport.width }}></div>
              </div>
              <span style={{ width: "70px", textAlign: "right" }}>{sport.cost}</span>
            </div>
          ))}
        </section>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: "18px" }}>
        <section className="card">
          <div className="lbl">Recently added</div>
          {summary.recently_added.length === 0 ? <div className="card-table-count">No cards yet.</div> : null}
          {summary.recently_added.map((card) => (
            <button key={card.id} className="sp" {...cardLink({ id: card.id, title: card.description })}>
              {card.serial}
              {" · "}
              {card.description}
            </button>
          ))}
        </section>
        <section className="card" hidden={!can("see_cost")}>
          <div className="lbl">Lots: best and worst return</div>
          {lots.length === 0 ? <div className="card-table-count">No lot has a recorded sale yet.</div> : null}
          {lots.map((lot) => (
            <button
              key={lot.lot}
              className="sp"
              onClick={goLots}
              style={{ display: "flex", justifyContent: "space-between" }}
            >
              <span>{lot.lot}</span>
              <b>{lot.label}</b>
            </button>
          ))}
        </section>
      </div>
    </>
  );
}

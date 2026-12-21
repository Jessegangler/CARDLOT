// The card database on the real server: search, status views, sorting, and Load more.
// Replaces the mockup's made-up table. Clicking a row opens Card details. What the server does not send yet
// is listed in the BACKEND note below.
// BACKEND (inventory): CardOut has id, serial, description, status, cost_cents, group_count. The mockup's other
// columns need: purchase_date, listed_price_cents, location, assigned_to, days_in_stock (or listed_date),
// times_shown, sport. Those columns come back when the server sends them.

import { useCallback, useRef, useState } from "react";
import { useLoad } from "../../bookkeeping/useLoad";
import "../inventory.css";
import { formatCents } from "../purchase/purchaseLogic";
import { CardDetails } from "./CardDetails";
import { landOn } from "./cardMotion";
import { loadCards } from "./cardsApi";
import { STATUS_LABELS, VIEWS, costLabel, nextSort, sortCards, type Sort, type SortKey } from "./cardTableLogic";

const PAGE = 100;
const COLUMNS: { key: SortKey; label: string }[] = [
  { key: "status", label: "Status" },
  { key: "serial", label: "Serial #" },
  { key: "description", label: "Card title" },
  { key: "cost_cents", label: "Total cost" },
];

export function CardTable() {
  const [viewKey, setViewKey] = useState("in_stock");
  const [typed, setTyped] = useState("");
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const [sort, setSort] = useState<Sort>({ key: "serial", ascending: true });
  const [openId, setOpenId] = useState<number | null>(null);
  const rowRefs = useRef(new Map<number, HTMLTableRowElement>());
  const spotOf = useCallback(
    () => (openId === null ? null : (rowRefs.current.get(openId)?.getBoundingClientRect() ?? null)),
    [openId],
  );
  const closeDetails = () => {
    landOn(openId === null ? null : (rowRefs.current.get(openId) ?? null));
    setOpenId(null);
  };

  const statuses = VIEWS.find((view) => view.key === viewKey)?.statuses ?? [];
  const query = { statuses, search, limit };
  const cards = useLoad(() => loadCards(query), JSON.stringify(query));
  const rows = sortCards(cards.data ?? [], sort);
  const mightHaveMore = (cards.data?.length ?? 0) >= limit;

  const changeView = (key: string) => {
    setViewKey(key);
    setLimit(PAGE);
  };
  const runSearch = () => {
    setSearch(typed);
    setLimit(PAGE);
  };

  return (
    <>
      <div className="card card-table-filters">
        <label className="card-table-search">
          <span className="lbl">Search</span>
          <input
            className="in"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            onKeyDown={(e) => (e.key === "Enter" ? runSearch() : undefined)}
            placeholder="Title, player, set or serial #"
          />
        </label>
        <button className="btn2" onClick={runSearch}>
          Search
        </button>
        <div className="card-table-views">
          {VIEWS.map((view) => (
            <button
              key={view.key}
              className={view.key === viewKey ? "chip card-table-view on" : "chip card-table-view"}
              onClick={() => changeView(view.key)}
            >
              {view.label}
            </button>
          ))}
        </div>
      </div>

      <div className="card card-table">
        <div className="card-table-count">
          {cards.loading ? "Loading…" : `${rows.length}${mightHaveMore ? "+" : ""} cards`}
        </div>
        {cards.error ? (
          <div role="alert" className="purchase-error card-table-count">
            {cards.error}
          </div>
        ) : null}
        <table>
          <thead>
            <tr>
              {COLUMNS.map((column) => (
                <th key={column.key}>
                  <button className="card-table-sort" onClick={() => setSort(nextSort(sort, column.key))}>
                    {column.label}
                    {sort.key === column.key ? (sort.ascending ? " ▲" : " ▼") : ""}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((card) => (
              <tr
                key={card.id}
                ref={(row) => {
                  if (row) rowRefs.current.set(card.id, row);
                  else rowRefs.current.delete(card.id);
                }}
                className="tr"
                onClick={() => setOpenId(card.id)}
              >
                <td>
                  <span className={`chip card-status card-status-${card.status}`}>{STATUS_LABELS[card.status]}</span>
                </td>
                <td className="card-table-serial">{card.serial}</td>
                <td>{card.description}</td>
                <td>{costLabel(card, formatCents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!cards.loading && rows.length === 0 && !cards.error ? (
          <div className="card-table-count">No cards match.</div>
        ) : null}
        {mightHaveMore ? (
          <button className="btn2 card-table-more" onClick={() => setLimit(limit + PAGE)}>
            Load more
          </button>
        ) : null}
      </div>
      {openId !== null ? (
        <CardDetails cardId={openId} onClose={closeDetails} onSaved={cards.reload} spotOf={spotOf} />
      ) : null}
    </>
  );
}

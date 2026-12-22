// The card database on the real server: search as you type, status views, filters, sorting, and Load more, with the
// count of matching cards. The server does the searching, filtering and sorting, over every card. Clicking a row opens
// Card details. Days in stock is for cards on hand.

import { useCallback, useEffect, useRef, useState } from "react";
import { useAction, useLoad } from "../../bookkeeping/useLoad";
import { saveFile } from "../../../lib/apiClient";
import { todayLocal } from "../../performance/dateRange";
import "../inventory.css";
import { formatCents } from "../purchase/purchaseLogic";
import { CardDetails } from "./CardDetails";
import { CardFilterPanel } from "./CardFilterPanel";
import { CardPeek, peekRow } from "./CardPeek";
import { sportIcon } from "./cardEditLogic";
import { cardsCsv } from "./cardsCsv";
import { landOn } from "./cardMotion";
import { CardSearchBox } from "./CardSearchBox";
import { SheetDrop } from "./SheetDrop";
import {
  loadCards,
  loadContents,
  loadFilterChoices,
  type CardFilters,
  type CardRow,
  type Sort,
  type SortKey,
} from "./cardsApi";
import { NO_FILTERS, STATUS_LABELS, VIEWS, costLabel, countFilters, daysInStock, nextSort } from "./cardTableLogic";

const PAGE = 100;
/** How long to wait after the last key before searching. */
const TYPING_PAUSE_MS = 250;
const dash = (text: string | null | undefined) => text || "—";

/** The columns of the card table, in order: what each shows and what it sorts by. */
const COLUMNS: { key: SortKey; label: string; cell: (card: CardRow) => string; className?: string }[] = [
  { key: "status", label: "Status", cell: (card) => STATUS_LABELS[card.status] },
  { key: "serial", label: "Serial #", cell: (card) => card.serial, className: "card-table-serial" },
  { key: "sport", label: "Sport", cell: (card) => (card.sport ? sportIcon(card.sport) : "—") },
  { key: "description", label: "Card title", cell: (card) => card.description },
  { key: "lot", label: "Lot", cell: (card) => dash(card.lot) },
  { key: "assigned_to", label: "Assigned to", cell: (card) => dash(card.assigned_to) },
  { key: "purchase_date", label: "Purchase date", cell: (card) => dash(card.purchase_date) },
  { key: "cost_cents", label: "Total cost", cell: (card) => costLabel(card, formatCents) },
  {
    key: "listed_price_cents",
    label: "Listed price",
    cell: (card) => (card.listed_price_cents === null ? "—" : formatCents(card.listed_price_cents)),
  },
  { key: "days_in_stock", label: "Days in stock", cell: (card) => dash(daysLabel(daysInStock(card))) },
  { key: "location", label: "Location", cell: (card) => dash(card.location) },
];

/** "Showing 100 of 431 cards", or "431 cards" when they're all here. */
function countLabel(shown: number, total: number | null): string {
  if (total === null || total === shown) return `${shown} card${shown === 1 ? "" : "s"}`;
  return `Showing ${shown} of ${total} cards`;
}

function daysLabel(days: number | null): string {
  return days === null ? "" : `${days} d`;
}

interface CardTableProps {
  /** Goes up when cards are added or cleared elsewhere, so the table loads again. */
  cardsAdded?: number;
  /** The inventory sheet was dropped here; the message says what came in. */
  onImported: (message: string) => void;
  /** A search to start with, e.g. from "See all 38 cards" in the search bar. */
  initialSearch?: string;
}

export function CardTable({ cardsAdded = 0, onImported, initialSearch = "" }: CardTableProps) {
  // A search from the search bar covers every card, sold ones too, so it starts on All.
  const [viewKey, setViewKey] = useState(initialSearch ? "all" : "in_stock");
  const [typed, setTyped] = useState(initialSearch);
  const [search, setSearch] = useState(initialSearch);
  const [filters, setFilters] = useState<CardFilters>(NO_FILTERS);
  const [showFilters, setShowFilters] = useState(false);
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
  const query = { statuses, search, filters, sort, limit };
  const cards = useLoad(() => loadCards(query), `${cardsAdded} ${JSON.stringify(query)}`);
  const exported = useAction();
  const choices = useLoad(loadFilterChoices, String(cardsAdded));
  const rows = cards.data?.items ?? [];
  const total = cards.data?.total ?? null;
  const mightHaveMore = total === null ? rows.length >= limit : rows.length < total;
  const contents = useLoad(loadContents, String(cardsAdded));
  // Cards sold in the app stay when the inventory is emptied, and the sheet can still come in as new.
  const isEmpty = contents.data !== null && contents.data.cards === contents.data.sold_in_app;
  const filterCount = countFilters(filters);

  const changeView = (key: string) => {
    setViewKey(key);
    setLimit(PAGE);
  };
  const changeFilters = (changed: CardFilters) => {
    setFilters(changed);
    setLimit(PAGE);
  };
  const runSearch = useCallback(() => {
    setSearch(typed);
    setLimit(PAGE);
  }, [typed]);
  /** A title picked from the suggestions: search for it now, without waiting for the typing pause. */
  const searchFor = (text: string) => {
    setTyped(text);
    setSearch(text);
    setLimit(PAGE);
  };
  useEffect(() => {
    if (typed === search) return;
    const timer = setTimeout(runSearch, TYPING_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [typed, search, runSearch]);
  const exportCsv = () =>
    void exported.run(async () => {
      const { items } = await loadCards({ ...query, limit: Infinity });
      saveFile(new Blob([cardsCsv(items)], { type: "text/csv" }), `cardlot-inventory-${todayLocal()}.csv`);
    });
  const saved = () => {
    cards.reload();
    choices.reload();
  };

  return (
    <>
      <div className="card card-table-filters">
        <CardSearchBox typed={typed} statuses={statuses} onType={setTyped} onSearch={searchFor} />
        <button className="btn2" aria-expanded={showFilters} onClick={() => setShowFilters(!showFilters)}>
          Filters{filterCount ? ` (${filterCount})` : ""} {showFilters ? "▴" : "▾"}
        </button>
        {filterCount || typed ? (
          <button
            className="btn2"
            onClick={() => {
              changeFilters(NO_FILTERS);
              setTyped("");
            }}
          >
            Clear all
          </button>
        ) : null}
        <button
          className="btn2"
          disabled={exported.busy}
          title="Every card that matches the search and filters, for Excel or Google Sheets"
          onClick={exportCsv}
        >
          {exported.busy ? "Exporting…" : "Export CSV"}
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
        {showFilters ? <CardFilterPanel filters={filters} choices={choices.data} change={changeFilters} /> : null}
      </div>

      <div className="card card-table">
        <div className="card-table-count">{cards.loading ? "Loading…" : countLabel(rows.length, total)}</div>
        {exported.error ? (
          <div role="alert" className="purchase-error card-table-count">
            {exported.error}
          </div>
        ) : null}
        {cards.error ? (
          <div role="alert" className="purchase-error card-table-count">
            {cards.error}
          </div>
        ) : null}
        {isEmpty ? <SheetDrop onImported={onImported} /> : null}
        <table hidden={isEmpty && rows.length === 0}>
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
                {...peekRow({ title: card.description, sport: card.sport })}
              >
                {COLUMNS.map((column) =>
                  column.key === "status" ? (
                    <td key={column.key}>
                      <span className={`chip card-status card-status-${card.status}`}>{column.cell(card)}</span>
                    </td>
                  ) : column.key === "sport" && card.sport ? (
                    <td key={column.key}>
                      <span className="card-table-ball" role="img" aria-label={card.sport} title={card.sport}>
                        {column.cell(card)}
                      </span>
                    </td>
                  ) : (
                    <td key={column.key} className={column.className}>
                      {column.cell(card)}
                    </td>
                  ),
                )}
              </tr>
            ))}
          </tbody>
        </table>
        {!cards.loading && rows.length === 0 && !cards.error && !isEmpty ? (
          <div className="card-table-count">No cards match.</div>
        ) : null}
        {mightHaveMore ? (
          <button className="btn2 card-table-more" onClick={() => setLimit(limit + PAGE)}>
            Load more
          </button>
        ) : null}
      </div>
      {openId === null ? <CardPeek /> : null}
      {openId !== null ? <CardDetails cardId={openId} onClose={closeDetails} onSaved={saved} spotOf={spotOf} /> : null}
    </>
  );
}

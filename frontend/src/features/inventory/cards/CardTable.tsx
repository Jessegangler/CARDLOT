// The card database on the real server: search as you type, status views, filters, sorting, and Load more, with the
// count of matching cards. The server does the searching, filtering and sorting, over every card. Clicking a row opens
// Card details. Days in stock is for cards on hand.
// Ticking cards (or the keys in bulkEditLogic.KEYS) selects them for BulkEditBar, which changes many at once (#147).

import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { useAction, useLoad } from "../../bookkeeping/useLoad";
import { saveFile } from "../../../lib/apiClient";
import { todayLocal } from "../../performance/dateRange";
import "../inventory.css";
import { formatCents } from "../purchase/purchaseLogic";
import { BulkEditBar } from "./BulkEditBar";
import { idsBetween, isTyping, KEYS, toggled } from "./bulkEditLogic";
import { CardDetails } from "./CardDetails";
import { CardFilterPanel } from "./CardFilterPanel";
import { CardPeek, peekRow } from "./CardPeek";
import { sportIcon } from "./cardEditLogic";
import { cardsCsv } from "./cardsCsv";
import { landOn } from "./cardMotion";
import { CardSearchBox } from "./CardSearchBox";
import { SheetDrop } from "./SheetDrop";
import {
  bulkUndo,
  loadCards,
  loadContents,
  loadFilterChoices,
  type CardFilters,
  type BulkUndoItem,
  type CardRow,
  type Sort,
  type SortKey,
} from "./cardsApi";
import { NO_FILTERS, STATUS_LABELS, VIEWS, costLabel, countFilters, daysInStock, nextSort } from "./cardTableLogic";

const PAGE = 100;
/** How long to wait after the last key before searching. */
const TYPING_PAUSE_MS = 250;
/** On a phone the headings are gone, so these say what they are. */
const PHONE_LABELS: Partial<Record<SortKey, string>> = {
  lot: "Lot",
  cost_cents: "Cost",
  listed_price_cents: "Listed",
  days_in_stock: "In stock",
};
const dash = (text: string | null | undefined) => text || "—";

/** The columns of the card table, in order: what each shows and what it sorts by. The rest is in Card details. */
const COLUMNS: { key: SortKey; label: string; cell: (card: CardRow) => string; className?: string }[] = [
  { key: "status", label: "Status", cell: (card) => STATUS_LABELS[card.status] },
  { key: "description", label: "Card title", cell: (card) => card.description, className: "card-table-title" },
  { key: "sport", label: "Sport", cell: (card) => (card.sport ? sportIcon(card.sport) : "—") },
  { key: "lot", label: "Lot", cell: (card) => dash(card.lot), className: "card-table-words" },
  {
    key: "cost_cents",
    label: "Total cost",
    cell: (card) => costLabel(card, formatCents),
    className: "card-table-number",
  },
  {
    key: "listed_price_cents",
    label: "Listed price",
    cell: (card) => (card.listed_price_cents === null ? "—" : formatCents(card.listed_price_cents)),
    className: "card-table-number",
  },
  {
    key: "days_in_stock",
    label: "Days in stock",
    cell: (card) => dash(daysLabel(daysInStock(card))),
    className: "card-table-number",
  },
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
  // Selected cards: ids, plus the rows behind them (a "select all" may reach cards not loaded in the table yet).
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [known, setKnown] = useState<Map<number, CardRow>>(new Map());
  const [anchor, setAnchor] = useState<number | null>(null);
  const [cursor, setCursor] = useState(-1);
  const [editing, setEditing] = useState(false);
  const [showKeys, setShowKeys] = useState(false);
  const [undo, setUndo] = useState<{ items: BulkUndoItem[]; summary: string } | null>(null);
  const bulk = useAction();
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

  // A new search, view or filter clears the selection, so nobody changes cards they can't see.
  // Reset while rendering, as React suggests for state that follows a prop, not in an effect.
  const matchKey = JSON.stringify({ statuses, search, filters });
  const [selectionKey, setSelectionKey] = useState(matchKey);
  if (selectionKey !== matchKey) {
    setSelectionKey(matchKey);
    setSelected(new Set());
    setKnown(new Map());
    setAnchor(null);
    setEditing(false);
  }
  const select = (ids: number[], on = true) => {
    const next = new Set(selected);
    for (const id of ids) {
      if (on) next.add(id);
      else next.delete(id);
    }
    setSelected(next);
  };
  const tick = (card: CardRow, event: MouseEvent | KeyboardEvent) => {
    if (event.shiftKey && anchor !== null) select(idsBetween(rows, anchor, card.id));
    else setSelected(toggled(selected, card.id));
    setAnchor(card.id);
  };
  const selectAllMatching = () =>
    void bulk.run(async () => {
      const { items } = await loadCards({ ...query, limit: Infinity });
      setKnown(new Map(items.map((card) => [card.id, card])));
      setSelected(new Set(items.map((card) => card.id)));
    });
  const rowOf = (id: number) => known.get(id) ?? rows.find((card) => card.id === id);
  const chosen = [...selected].map(rowOf).filter((card): card is CardRow => card !== undefined);
  const undoLast = () =>
    void bulk.run(async () => {
      if (!undo) return;
      await bulkUndo(undo.items);
      setUndo(null);
      saved();
    });

  /** The table's keys; they do nothing while typing in a box or with a card window open. */
  const onKey = (event: KeyboardEvent) => {
    if (isTyping(event.target) || openId !== null || editing) return;
    const move = (step: number) => {
      const next = Math.max(0, Math.min(rows.length - 1, cursor + step));
      if (event.shiftKey && rows[next]) {
        const from = anchor ?? rows[Math.max(cursor, 0)]?.id ?? rows[next].id;
        select(idsBetween(rows, from, rows[next].id));
        if (anchor === null) setAnchor(from);
      }
      setCursor(next);
      rowRefs.current.get(rows[next]?.id)?.scrollIntoView?.({ block: "nearest" });
    };
    if (event.key === "ArrowDown") move(1);
    else if (event.key === "ArrowUp") move(-1);
    else if (event.key === " " && rows[cursor]) tick(rows[cursor], event);
    else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "a") selectAllMatching();
    else if (event.key.toLowerCase() === "e" && selected.size) setEditing(true);
    else if (event.key === "?") setShowKeys(!showKeys);
    else if (event.key === "Escape") {
      if (showKeys) setShowKeys(false);
      else setSelected(new Set());
    } else return;
    event.preventDefault();
  };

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
  function saved() {
    cards.reload();
    choices.reload();
  }

  return (
    <>
      <div className="inv-search">
        <div className="inv-search-row">
          <CardSearchBox typed={typed} statuses={statuses} onType={setTyped} onSearch={searchFor} />
          <button
            className="inv-filter-button"
            aria-expanded={showFilters}
            onClick={() => setShowFilters(!showFilters)}
          >
            <svg viewBox="0 0 20 20" aria-hidden="true">
              <path d="M1 2h18l-7 8.5V18l-4-2.5v-5z" />
            </svg>
            Filters
            {filterCount ? <span className="inv-filter-count">{filterCount}</span> : null}
          </button>
          {filterCount || typed ? (
            <button
              className="inv-quiet"
              onClick={() => {
                changeFilters(NO_FILTERS);
                setTyped("");
              }}
            >
              Clear all
            </button>
          ) : null}
          <button
            className="inv-quiet"
            disabled={exported.busy}
            title="Every card that matches the search and filters, for Excel or Google Sheets"
            onClick={exportCsv}
          >
            {exported.busy ? "Exporting…" : "Export CSV"}
          </button>
        </div>
        {showFilters ? <CardFilterPanel filters={filters} choices={choices.data} change={changeFilters} /> : null}
        <div className="inv-tabs">
          {VIEWS.map((view) => (
            <button
              key={view.key}
              className={view.key === viewKey ? "inv-tab on" : "inv-tab"}
              aria-pressed={view.key === viewKey}
              onClick={() => changeView(view.key)}
            >
              {view.label}
            </button>
          ))}
        </div>
      </div>

      {selected.size || undo ? (
        <div className="card bulk-strip" role="status">
          {selected.size ? (
            <>
              <b>{selected.size} selected</b>
              {total !== null && selected.size < total ? (
                <button className="btn2" disabled={bulk.busy} onClick={selectAllMatching}>
                  Select all {total} that match
                </button>
              ) : null}
              <button className="btn" onClick={() => setEditing(true)}>
                Change selected (E)
              </button>
              <button className="btn2" onClick={() => setSelected(new Set())}>
                Clear
              </button>
            </>
          ) : null}
          {undo ? (
            <span className="bulk-undo">
              Saved: {undo.summary}.{" "}
              <button className="btn2" disabled={bulk.busy} onClick={undoLast}>
                Undo
              </button>
            </span>
          ) : null}
          {bulk.error ? (
            <span role="alert" className="purchase-error">
              {bulk.error}
            </span>
          ) : null}
        </div>
      ) : null}
      {editing && chosen.length ? (
        <BulkEditBar
          cards={chosen}
          close={() => setEditing(false)}
          saved={(result, summary) => {
            setEditing(false);
            setSelected(new Set());
            setUndo(result.undo.length ? { items: result.undo, summary } : null);
            saved();
          }}
        />
      ) : null}

      <div className="card card-table" tabIndex={0} aria-label="Cards. Press ? for keys" onKeyDown={onKey}>
        <div className="card-table-count">
          {cards.loading ? "Loading…" : countLabel(rows.length, total)}
          <button className="card-table-keys" aria-expanded={showKeys} onClick={() => setShowKeys(!showKeys)}>
            ? Keys
          </button>
        </div>
        {showKeys ? (
          <dl className="bulk-keys">
            {KEYS.map(([key, what]) => (
              <div key={key}>
                <dt>{key}</dt>
                <dd>{what}</dd>
              </div>
            ))}
          </dl>
        ) : null}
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
              <th className="card-table-tick">
                <input
                  type="checkbox"
                  aria-label="Select the cards shown"
                  checked={rows.length > 0 && rows.every((card) => selected.has(card.id))}
                  onChange={(e) =>
                    select(
                      rows.map((card) => card.id),
                      e.target.checked,
                    )
                  }
                />
              </th>
              {COLUMNS.map((column) => (
                <th key={column.key} className={column.className}>
                  <button className="card-table-sort" onClick={() => setSort(nextSort(sort, column.key))}>
                    {column.label}
                    {sort.key === column.key ? (sort.ascending ? " ▲" : " ▼") : ""}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((card, index) => (
              <tr
                key={card.id}
                ref={(row) => {
                  if (row) rowRefs.current.set(card.id, row);
                  else rowRefs.current.delete(card.id);
                }}
                className={[
                  "tr",
                  selected.has(card.id) ? "card-row-picked" : "",
                  index === cursor ? "card-row-cursor" : "",
                ].join(" ")}
                aria-selected={selected.has(card.id)}
                onClick={() => setOpenId(card.id)}
                {...peekRow({ title: card.description, sport: card.sport })}
              >
                <td className="card-table-tick" onClick={(event) => event.stopPropagation()}>
                  <input
                    type="checkbox"
                    aria-label={`Select ${card.serial}`}
                    checked={selected.has(card.id)}
                    onChange={() => undefined}
                    onClick={(event) => tick(card, event)}
                  />
                </td>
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
                    <td key={column.key} className={column.className} data-label={PHONE_LABELS[column.key]}>
                      {column.cell(card)}
                      {column.key === "description" ? <small>{card.serial}</small> : null}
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

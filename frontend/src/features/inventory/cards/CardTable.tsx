// The card database on the real server: search as you type, status views, filters, sorting, and Load more, with the
// count of matching cards. The server does the searching, filtering and sorting, over every card. Clicking a row opens
// Card details. Days in stock is for cards on hand.
// Ticking cards (or the keys in bulkEditLogic.KEYS) selects them for BulkEditBar, which changes many at once (#147).

import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { Overlay } from "../../../lib/Overlay";
import { SlidingRow } from "../../../lib/SlidingRow";
import { can, canSellOnEbay } from "../../../lib/whoIsIn";
import { useAction, useLoad } from "../../bookkeeping/useLoad";
import { saveFile } from "../../../lib/apiClient";
import { todayLocal } from "../../performance/dateRange";
import "../inventory.css";
import { BulkEditBar } from "./BulkEditBar";
import { idsBetween, isTyping, KEYS, toggled } from "./bulkEditLogic";
import { CardDetails } from "./CardDetails";
import { CardFilterPanel } from "./CardFilterPanel";
import { peekRow } from "./CardPeek";
import { cardsCsv } from "./cardsCsv";
import { ColumnMenu } from "./ColumnMenu";
import { FIXED_COLUMN, columnsFor, moveColumn, type ColumnKey } from "./columns";
import { landOn } from "./cardMotion";
import { CardSearchBox } from "./CardSearchBox";
import { loadWatches, type Watch } from "../../sabo/saboWatchesApi";
import { LowValueRow } from "../lowValue/LowValueRow";
import { showsPile } from "../lowValue/lowValueLogic";
import { WriteOffCardsForm, type LeavingCard } from "../returns/WriteOffCardsForm";
import { SaboSeller } from "../saboSeller/SaboSeller";
import { SheetDrop } from "./SheetDrop";
import { SpreadsheetModal } from "../spreadsheet/SpreadsheetModal";
import {
  bulkUndo,
  loadCards,
  loadContents,
  loadFilterChoices,
  type CardFilters,
  type BulkUndoItem,
  type CardRow,
  type SaboCards,
  type Sort,
} from "./cardsApi";
import { NO_FILTERS, VIEWS, countFilters, countLabel, filterChips, nextSort, viewsToPick } from "./cardTableLogic";
import { cleanSettings, loadViewSettings, makeSaver, type ViewSettings } from "./viewSettings";

const PAGE = 100;
/** How long to wait after the last key before searching. */
const TYPING_PAUSE_MS = 250;

interface CardTableProps {
  /** Goes up when cards are added or cleared elsewhere, so the table loads again. */
  cardsAdded?: number;
  /** The inventory sheet was dropped here; the message says what came in. */
  onImported: (message: string) => void;
  /** A search to start with, e.g. from "See all 38 cards" in the search bar. */
  initialSearch?: string;
  /** Only the cards Sabo means, when one of its lines was opened (#264). */
  initialOnly?: SaboCards | null;
  /** Whether what this person books posts at once. */
  canPost?: boolean;
  /** Opens the Low-value cards tab. Without it, their row above the table is left out. */
  openLowValue?: () => void;
  /** "Sell to a buyer" for the ticked cards (#272). Without it, the button is left out. */
  onSell?: (cards: CardRow[]) => void;
}

/** Opens the table the way this person left it: their filters, status tab and columns. */
export function CardTable(props: CardTableProps) {
  const settings = useLoad(loadViewSettings);
  if (settings.data) return <LoadedCardTable {...props} settings={settings.data} />;
  // Without them the table still works, but nothing is saved, so the ones on the server aren't lost.
  if (settings.error) return <LoadedCardTable {...props} settings={cleanSettings(null)} problem={settings.error} />;
  return <div className="inv-search inv-search-loading">Loading…</div>;
}

interface LoadedCardTableProps extends CardTableProps {
  settings: ViewSettings;
  /** Why this person's settings could not be loaded. */
  problem?: string;
}

function LoadedCardTable({
  cardsAdded = 0,
  onImported,
  initialSearch = "",
  initialOnly = null,
  canPost = false,
  openLowValue,
  onSell,
  settings,
  problem = "",
}: LoadedCardTableProps) {
  // A search from the search bar, or a line of Sabo's, covers every card, sold ones too, so it starts on All without the saved filters.
  // They stay saved until this person changes a filter here.
  /** A spreadsheet that was dropped on the empty inventory and is not the inventory sheet. */
  const [spreadsheet, setSpreadsheet] = useState<File | null>(null);
  const [viewKey, setViewKey] = useState(initialSearch || initialOnly ? "all" : settings.view);
  const [typed, setTyped] = useState(initialSearch);
  const [search, setSearch] = useState(initialSearch);
  const [filters, setFilters] = useState<CardFilters>(initialSearch || initialOnly ? NO_FILTERS : settings.filters);
  const [only, setOnly] = useState(initialOnly);
  const [columnKeys, setColumnKeys] = useState(settings.columns);
  const [dragged, setDragged] = useState<ColumnKey | null>(null);
  const [saveProblem, setSaveProblem] = useState(problem && "Your saved filters and columns could not be loaded.");
  const [saver] = useState(() => (problem ? null : makeSaver(settings, setSaveProblem)));
  useEffect(() => () => saver?.flush(), [saver]);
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
  const [ticked, setSelected] = useState<Set<number>>(new Set());
  const [known, setKnown] = useState<Map<number, CardRow>>(new Map());
  const [anchor, setAnchor] = useState<number | null>(null);
  const [cursor, setCursor] = useState(-1);
  const [editing, setEditing] = useState(false);
  /** The cards that are lost, damaged or given away, while their form is open. */
  const [leaving, setLeaving] = useState<LeavingCard[] | null>(null);
  const [toEbay, setToEbay] = useState<CardRow[] | null>(null);
  const [showKeys, setShowKeys] = useState(false);
  const [undo, setUndo] = useState<{ items: BulkUndoItem[]; summary: string } | null>(null);
  const bulk = useAction();
  /** Prices from the last bulk edit or undo that eBay didn't take (#228). */
  const [ebayProblems, setEbayProblems] = useState<string[]>([]);
  const closeDetails = () => {
    landOn(openId === null ? null : (rowRefs.current.get(openId) ?? null));
    setOpenId(null);
  };

  const statuses = VIEWS.find((view) => view.key === viewKey)?.statuses ?? [];
  const query = { statuses, search, filters, sort, limit, only };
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

  // A card that left the list, such as one that was just sold, isn't selected any more.
  const shown = rows.length === total ? new Set(rows.map((card) => card.id)) : null;
  const selected = shown ? new Set([...ticked].filter((id) => shown.has(id))) : ticked;

  // A new search, view or filter clears the selection, so nobody changes cards they can't see.
  // Reset while rendering, as React suggests for state that follows a prop, not in an effect.
  const matchKey = JSON.stringify({ statuses, search, filters, only });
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
  // The table's own rows are the latest: `known` is only for the cards it hasn't loaded.
  const latest = new Map([...known, ...rows.map((card) => [card.id, card] as const)]);
  const chosen = [...selected].map((id) => latest.get(id)).filter((card): card is CardRow => card !== undefined);
  const undoLast = () =>
    void bulk.run(async () => {
      if (!undo) return;
      const result = await bulkUndo(undo.items);
      setEbayProblems(result.ebay_price_problems ?? []);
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
    saver?.change({ view: key, filters });
  };
  const changeFilters = (changed: CardFilters) => {
    setFilters(changed);
    setLimit(PAGE);
    saver?.change({ filters: changed, view: viewKey });
  };
  const changeColumns = (keys: ColumnKey[]) => {
    setColumnKeys(keys);
    saver?.change({ columns: keys });
  };
  const resetFilters = () => {
    changeFilters(NO_FILTERS);
    setOnly(null);
    setTyped("");
  };
  const columns = columnsFor(columnKeys);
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
  /** Cards that no longer match stay as they were, so that they don't drop out of the selection unnoticed. */
  const refreshKnown = async () => {
    const { items } = await loadCards({ ...query, limit: Infinity });
    setKnown((before) => new Map([...before, ...items.map((card) => [card.id, card] as const)]));
  };
  function saved() {
    cards.reload();
    choices.reload();
    if (known.size) void bulk.run(refreshKnown);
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
          <button
            hidden={!can("export")}
            className="inv-quiet"
            disabled={exported.busy}
            title="Every card that matches the search and filters, for Excel or Google Sheets"
            onClick={exportCsv}
          >
            {exported.busy ? "Exporting…" : "Export CSV"}
          </button>
        </div>
        {showFilters ? <CardFilterPanel filters={filters} choices={choices.data} change={changeFilters} /> : null}
        {only ? <SaboChip only={only} clear={() => setOnly(null)} /> : null}
        {filterCount ? (
          <div className="inv-chips">
            {filterChips(filters).map((chip) => (
              <button
                key={chip.label}
                className="inv-chip"
                aria-label={`Take off ${chip.label}`}
                onClick={() => changeFilters(chip.without)}
              >
                {chip.label} <span aria-hidden="true">✕</span>
              </button>
            ))}
            <button className="inv-chip-reset" onClick={resetFilters}>
              Reset filters
            </button>
          </div>
        ) : null}
        <SlidingRow className="inv-tabs" open={viewKey}>
          {viewsToPick(viewKey).map((view) => (
            <button
              key={view.key}
              className={`inv-tab inv-tab-${view.key}${view.key === viewKey ? " on" : ""}`}
              aria-pressed={view.key === viewKey}
              onClick={() => changeView(view.key)}
            >
              {view.label}
            </button>
          ))}
        </SlidingRow>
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
              <button className="btn" hidden={!can("bulk_change")} onClick={() => setEditing(true)}>
                Change selected (E)
              </button>
              {onSell ? (
                <button className="btn2" onClick={() => onSell(chosen)}>
                  Sell to a buyer
                </button>
              ) : null}
              {canSellOnEbay() && chosen.some((card) => card.status === "hold") ? (
                <button className="btn2" onClick={() => setToEbay(chosen.filter((card) => card.status === "hold"))}>
                  Sell on eBay
                </button>
              ) : null}
              <button className="btn2" hidden={!can("bulk_change")} onClick={() => setLeaving(chosen)}>
                Lost, damaged or given away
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
      {ebayProblems.length ? (
        <div role="alert" className="purchase-error">
          {ebayProblems.map((problem) => (
            <div key={problem}>{problem}</div>
          ))}
        </div>
      ) : null}
      {editing && chosen.length && can("bulk_change") ? (
        <BulkEditBar
          cards={chosen}
          choices={choices.data}
          close={() => setEditing(false)}
          saved={(result, summary) => {
            setEditing(false);
            setSelected(new Set());
            setUndo(result.undo.length ? { items: result.undo, summary } : null);
            setEbayProblems(result.ebay_price_problems ?? []);
            saved();
          }}
          refresh={saved}
        />
      ) : null}

      {toEbay ? (
        <SaboSeller
          only={toEbay}
          onClose={() => {
            setToEbay(null);
            saved(); // listed ones say Listed now
          }}
        />
      ) : null}
      {leaving ? (
        <Overlay label="Lost, damaged or given away">
          <WriteOffCardsForm
            cards={leaving}
            canPost={canPost}
            onClose={() => setLeaving(null)}
            onSaved={(message) => {
              setLeaving(null);
              setSelected(new Set());
              onImported(message);
            }}
          />
        </Overlay>
      ) : null}

      <div className="card card-table" tabIndex={0} aria-label="Cards. Press ? for keys" onKeyDown={onKey}>
        <div className="card-table-count">
          {cards.loading ? "Loading…" : countLabel(rows.length, cards.data)}
          {total && selected.size === 0 ? (
            <button
              className="card-table-keys inv-select-all"
              hidden={!can("bulk_change")}
              disabled={bulk.busy}
              onClick={selectAllMatching}
            >
              Select all {total} to change them
            </button>
          ) : null}
          <ColumnMenu shown={columnKeys} change={changeColumns} />
          <button className="card-table-keys inv-keys" aria-expanded={showKeys} onClick={() => setShowKeys(!showKeys)}>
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
        {saveProblem ? (
          <div role="alert" className="purchase-error card-table-count">
            {saveProblem}
          </div>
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
        {openLowValue && !only && showsPile(viewKey, search, filters) ? (
          <LowValueRow lot={filters.lot[0] ?? ""} changes={cardsAdded} open={openLowValue} />
        ) : null}
        {isEmpty ? <SheetDrop onImported={onImported} onOther={setSpreadsheet} /> : null}
        {spreadsheet ? (
          <SpreadsheetModal
            v={{ closeSpreadsheet: () => setSpreadsheet(null), inventoryChanged: onImported }}
            firstFile={spreadsheet}
          />
        ) : null}
        <div className="card-table-scroll">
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
                {columns.map((column) => (
                  <th
                    key={column.key}
                    className={[column.className, dragged === column.key ? "dragged" : ""].join(" ")}
                    draggable
                    onDragStart={() => setDragged(column.key)}
                    onDragEnd={() => setDragged(null)}
                    onDragOver={(event) => dragged && event.preventDefault()}
                    onDrop={() => dragged && changeColumns(moveColumn(columnKeys, dragged, column.key))}
                  >
                    {column.sort ? (
                      <button className="card-table-sort" onClick={() => setSort(nextSort(sort, column.sort!))}>
                        {column.label}
                        {sort.key === column.sort ? (sort.ascending ? " ▲" : " ▼") : ""}
                      </button>
                    ) : (
                      column.label
                    )}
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
                    <label>
                      <input
                        type="checkbox"
                        aria-label={`Select ${card.serial}`}
                        checked={selected.has(card.id)}
                        onChange={() => undefined}
                        onClick={(event) => tick(card, event)}
                      />
                    </label>
                  </td>
                  {columns.map((column) =>
                    column.key === "status" ? (
                      <td key={column.key}>
                        <span className={`chip card-status card-status-${card.status}`}>{column.cell(card)}</span>
                        {card.ebay_how ? <small className="card-table-how">{card.ebay_how}</small> : null}
                      </td>
                    ) : column.key === "sport" && card.sport ? (
                      <td key={column.key}>
                        <span className="card-table-ball" role="img" aria-label={card.sport} title={card.sport}>
                          {column.cell(card)}
                        </span>
                      </td>
                    ) : (
                      <td
                        key={column.key}
                        className={column.className}
                        data-label={column.key === FIXED_COLUMN ? undefined : column.label}
                      >
                        {column.cell(card)}
                        {column.key === FIXED_COLUMN && !columnKeys.includes("serial") ? (
                          <small>{card.serial}</small>
                        ) : null}
                        {column.key === FIXED_COLUMN && card.status === "hold" && canSellOnEbay() ? (
                          <button
                            className="card-table-ebay"
                            aria-label={`Sell ${card.serial} on eBay`}
                            onClick={(event) => {
                              event.stopPropagation(); // the row itself opens the card
                              setToEbay([card]);
                            }}
                          >
                            Sell on eBay
                          </button>
                        ) : null}
                      </td>
                    ),
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!cards.loading && rows.length === 0 && !cards.error && !isEmpty ? (
          <div className="inv-none">
            <span className="sbAv sbAvL" />
            <div>
              <b>No cards match.</b>
              {filterCount || typed || only ? (
                <button className="btn2" onClick={resetFilters}>
                  Reset search and filters
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
        {mightHaveMore ? (
          <button className="btn2 card-table-more" onClick={() => setLimit(limit + PAGE)}>
            Load more
          </button>
        ) : null}
      </div>
      {openId !== null ? (
        <CardDetails
          cardId={openId}
          onClose={closeDetails}
          onSaved={saved}
          spotOf={spotOf}
          onLeaving={(card) => {
            setOpenId(null);
            setLeaving([card]);
          }}
        />
      ) : null}
    </>
  );
}

/** Says that only the cards Sabo means are shown, and shows them all again with one click. */
function SaboChip({ only, clear }: { only: SaboCards; clear: () => void }) {
  const watches = useLoad(() => (only.words ? Promise.resolve<Watch[]>([]) : loadWatches()), only.watch);
  const name = only.words ?? watches.data?.find((watch) => watch.key === only.watch)?.about ?? "the cards it means";
  return (
    <div className="inv-chips">
      <button className="inv-chip" aria-label="Show every card again" onClick={clear}>
        Sabo: {name} <span aria-hidden="true">✕</span>
      </button>
    </div>
  );
}

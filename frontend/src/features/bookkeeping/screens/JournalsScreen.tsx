/**
 * Manual journals (B0), laid out like Xero's: a tab per status, search, dates, and a list where a click opens the
 * journal's debits and credits in place. The cost of goods sold journals the app writes for payouts
 * and for written-off cards are here too.
 */

import { Fragment, useState } from "react";
import { booksApi, type Entry, type Journal } from "../api";
import { money, shortDate } from "../format";
import { focusedId, type ScreenProps } from "../navigation";
import { Card, ErrorNote, LoadState } from "../ui";
import { useAction, useLoad } from "../useLoad";
import { JournalDetail } from "./journals/JournalDetail";
import { JournalForm, type JournalFormMode } from "./journals/JournalForm";
import {
  canEdit,
  DEFAULT_JOURNAL_SORT,
  DEFAULT_PAGE_SIZE,
  JOURNAL_TABS,
  journalCounts,
  nextJournalSort,
  PAGE_SIZES,
  visibleJournals,
  type JournalColumn,
  type JournalFilter,
  type JournalSort,
  type JournalTab,
} from "./journals/journalView";

const NO_FILTER: JournalFilter = { tab: "all", search: "", dateFrom: "", dateTo: "" };

/** Debit and Credit are always equal, so both sort by the journal's total. */
const COLUMNS: { label: string; column: JournalColumn; numeric?: boolean }[] = [
  { label: "Title", column: "narration" },
  { label: "Status", column: "status" },
  { label: "Date", column: "entry_date" },
  { label: "Debit", column: "total_cents", numeric: true },
  { label: "Credit", column: "total_cents", numeric: true },
  { label: "Files", column: "files", numeric: true },
];

export function JournalsScreen({ isApprover, focus }: ScreenProps) {
  const journals = useLoad(booksApi.journals);
  const accounts = useLoad(() => booksApi.accounts());
  const [filter, setFilter] = useState<JournalFilter>(NO_FILTER);
  const [sort, setSort] = useState<JournalSort>(DEFAULT_JOURNAL_SORT);
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [openId, setOpenId] = useState<number | null>(focusedId(focus) ?? null);
  const [ticked, setTicked] = useState<Set<number>>(new Set());
  const [form, setForm] = useState<JournalFormMode | null>(null);
  const action = useAction();

  const all = journals.data ?? [];
  const counts = journalCounts(all);
  const found = visibleJournals(all, filter, sort);
  const lastPage = Math.max(0, Math.ceil(found.length / pageSize) - 1);
  const shownPage = Math.min(page, lastPage);
  const rows = found.slice(shownPage * pageSize, (shownPage + 1) * pageSize);

  // As in Xero, only Draft and Posted have tick boxes: nothing can be done to voided journals together.
  const canTick = isApprover && (filter.tab === "draft" || filter.tab === "posted");
  const tickable = rows.filter((journal) => journal.status === "draft" || canEdit(journal));
  const tickedIds = tickable.filter((journal) => ticked.has(journal.id)).map((journal) => journal.id);

  function changeFilter(patch: Partial<JournalFilter>) {
    setFilter({ ...filter, ...patch });
    setPage(0);
    setTicked(new Set());
  }

  function toggle(id: number) {
    const next = new Set(ticked);
    if (!next.delete(id)) next.add(id);
    setTicked(next);
  }

  function reload() {
    setTicked(new Set());
    journals.reload();
  }

  /** Shows the saved journal open in the list, whatever tab or search was on. */
  function afterSave(saved: Entry, keepOpen: boolean) {
    reload();
    if (keepOpen) return;
    setForm(null);
    setFilter(NO_FILTER);
    setPage(0);
    setOpenId(saved.id);
  }

  const bulk = (kind: "post" | "delete" | "void") => action.run(() => booksApi.changeJournals(kind, tickedIds), reload);

  if (form) {
    return <JournalForm mode={form} accounts={accounts.data ?? []} onClose={() => setForm(null)} onSaved={afterSave} />;
  }

  return (
    <>
      {isApprover ? (
        <div className="bkRow bkActionBar">
          <button className="btn" onClick={() => setForm({ kind: "new" })}>
            New manual journal
          </button>
        </div>
      ) : null}
      <Card title="Manual journal entries" flow="B0">
        <div className="bkTabs" role="tablist">
          {JOURNAL_TABS.map((item) => (
            <button
              key={item.tab}
              role="tab"
              aria-selected={item.tab === filter.tab}
              className={item.tab === filter.tab ? "acctTab acctTabOn" : "acctTab"}
              onClick={() => changeFilter({ tab: item.tab as JournalTab })}
            >
              {item.label} <span className="bkMuted">({counts[item.tab]})</span>
            </button>
          ))}
        </div>

        <div className="bkRow bkToolbar">
          <input
            className="in bkSearch"
            type="search"
            placeholder="Search title, account or amount"
            aria-label="Search journals"
            value={filter.search}
            onChange={(e) => changeFilter({ search: e.target.value })}
          />
          <DateBox label="Start date" value={filter.dateFrom} onChange={(dateFrom) => changeFilter({ dateFrom })} />
          <DateBox label="End date" value={filter.dateTo} onChange={(dateTo) => changeFilter({ dateTo })} />
          <span style={{ flex: "1" }}></span>
          {canTick ? (
            <>
              <span className="bkMuted">{tickedIds.length ? `${tickedIds.length} selected` : ""}</span>
              {filter.tab === "draft" ? (
                <>
                  <button className="btn2" disabled={!tickedIds.length || action.busy} onClick={() => bulk("delete")}>
                    Delete
                  </button>
                  <button className="btn" disabled={!tickedIds.length || action.busy} onClick={() => bulk("post")}>
                    Post
                  </button>
                </>
              ) : (
                <button className="btn2" disabled={!tickedIds.length || action.busy} onClick={() => bulk("void")}>
                  Void
                </button>
              )}
            </>
          ) : null}
        </div>
        <ErrorNote text={action.error} />

        <LoadState
          loading={journals.loading}
          error={journals.error}
          empty={journals.data === null ? undefined : rows.length === 0}
          emptyText={all.length ? "No journals match." : "No manual journals yet."}
        >
          <div className="wide-table">
            <table className="bkTable bkStack">
              <thead>
                <tr>
                  {canTick ? (
                    <th className="bkTick">
                      <label className="bkTickBox">
                        <input
                          type="checkbox"
                          aria-label="Tick every journal shown"
                          disabled={!tickable.length}
                          checked={tickable.length > 0 && tickedIds.length === tickable.length}
                          onChange={(e) =>
                            setTicked(new Set(e.target.checked ? tickable.map((journal) => journal.id) : []))
                          }
                        />
                      </label>
                    </th>
                  ) : null}
                  {COLUMNS.map((item) => (
                    <th
                      key={item.label}
                      className={item.numeric ? "num" : undefined}
                      aria-sort={
                        sort.column === item.column ? (sort.ascending ? "ascending" : "descending") : undefined
                      }
                    >
                      <button className="bkSortHead" onClick={() => setSort(nextJournalSort(sort, item.column))}>
                        {item.label}
                        {sort.column === item.column ? (sort.ascending ? " ▲" : " ▼") : ""}
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((journal) => (
                  <Fragment key={journal.id}>
                    <JournalRow
                      journal={journal}
                      open={journal.id === openId}
                      onToggle={() => setOpenId(journal.id === openId ? null : journal.id)}
                      tick={
                        canTick
                          ? {
                              on: ticked.has(journal.id),
                              disabled: !tickable.includes(journal),
                              onChange: () => toggle(journal.id),
                            }
                          : undefined
                      }
                    />
                    {journal.id === openId ? (
                      <tr>
                        <td colSpan={COLUMNS.length + (canTick ? 1 : 0)} className="jrnOpen">
                          <JournalDetail
                            journal={journal}
                            isApprover={isApprover}
                            onEdit={() => setForm({ kind: "edit", journal })}
                            onCopy={() => setForm({ kind: "copy", journal })}
                            onChanged={reload}
                          />
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
          <div className="bkRow jrnPager">
            <label className="bkRow">
              Items per page
              <select
                className="in"
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setPage(0);
                }}
              >
                {PAGE_SIZES.map((size) => (
                  <option key={size}>{size}</option>
                ))}
              </select>
            </label>
            <span className="bkMuted">
              Showing {shownPage * pageSize + 1} to {shownPage * pageSize + rows.length} of {found.length}
            </span>
            <span style={{ flex: "1" }}></span>
            {lastPage > 0 ? (
              <>
                <button className="btn2" disabled={shownPage === 0} onClick={() => setPage(shownPage - 1)}>
                  Previous
                </button>
                <button className="btn2" disabled={shownPage === lastPage} onClick={() => setPage(shownPage + 1)}>
                  Next
                </button>
              </>
            ) : null}
          </div>
        </LoadState>
      </Card>
    </>
  );
}

function JournalRow({
  journal,
  open,
  onToggle,
  tick,
}: {
  journal: Journal;
  open: boolean;
  onToggle: () => void;
  tick?: { on: boolean; disabled: boolean; onChange: () => void };
}) {
  return (
    <tr className={tick?.on ? "jrnRow bkRowTicked" : "jrnRow"} onClick={onToggle}>
      {tick ? (
        <td className="bkTick" onClick={(e) => e.stopPropagation()}>
          <label className="bkTickBox">
            <input
              type="checkbox"
              aria-label={`Tick ${journal.narration}`}
              title={tick.disabled ? "Only journals written by hand here can be voided" : undefined}
              checked={tick.on}
              disabled={tick.disabled}
              onChange={tick.onChange}
            />
          </label>
        </td>
      ) : null}
      <td className="bkStackName">
        <button
          className="acctLink"
          aria-expanded={open}
          onClick={(e) => {
            e.stopPropagation();
            onToggle();
          }}
        >
          <span aria-hidden="true">{open ? "▾" : "▸"}</span> {journal.narration}
        </button>
      </td>
      <td>
        <JournalStatusPill status={journal.status} />
      </td>
      <td style={{ whiteSpace: "nowrap" }}>{shortDate(journal.entry_date)}</td>
      <td className="num" data-label="Debit">
        {money(journal.total_cents)}
      </td>
      <td className="num" data-label="Credit">
        {money(journal.total_cents)}
      </td>
      <td className="num" data-label="Files">
        {journal.files || ""}
      </td>
    </tr>
  );
}

function JournalStatusPill({ status }: { status: Journal["status"] }) {
  const label = JOURNAL_TABS.find((item) => item.tab === status)?.label;
  return <span className={`acctStatus jrnStatus-${status}`}>{label}</span>;
}

function DateBox({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className="bkRow bkMuted">
      {label}
      <input
        className="in"
        type="date"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        style={{ width: "auto" }}
      />
    </label>
  );
}

/** Journal Report (B9 C): every booked entry of any kind, one after another, with its debits and credits. */

import { useState } from "react";
import { booksApi, type ReportedJournal } from "../../api";
import { accountLabel, money, shortDate } from "../../format";
import type { GoTo } from "../../navigation";
import { Card, ErrorNote, LoadState } from "../../ui";
import { useAction, useLoad } from "../../useLoad";
import { JournalLines } from "../journals/JournalDetail";
import { quickRange, type DateRange } from "./reportDates";
import { DatePicker, ExportButtons } from "./ReportToolbar";

export function JournalReport({ go }: { go: GoTo }) {
  const [range, setRange] = useState<DateRange>(() => quickRange("Month to date", new Date()));
  const [search, setSearch] = useState("");
  const download = useAction();
  const hasDates = Boolean(range.from && range.to);
  const report = useLoad(
    () => (hasDates ? booksApi.journalReport(range.from, range.to) : Promise.resolve([])),
    `${range.from}|${range.to}`,
  );
  const needle = search.trim().toLowerCase();
  const journals = (report.data ?? []).filter((journal) => searchText(journal).includes(needle));

  return (
    <Card title="Journal Report" flow="B9 C">
      <div className="bkRow rptToolbar">
        <DatePicker range={range} onChange={setRange} />
        <label className="rptControl">
          Search
          <input
            className="in"
            type="search"
            placeholder="Title, account or amount"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <span style={{ flex: "1" }}></span>
        <ExportButtons
          busy={download.busy || !hasDates}
          onExport={(format) => download.run(() => booksApi.downloadJournalReport(range.from, range.to, format))}
        />
      </div>
      <div className="bkRow rptLayouts">
        <button className="acctLink" onClick={() => go("journals")}>
          Go to Manual journals
        </button>
      </div>
      <ErrorNote text={download.error} />
      <LoadState
        loading={report.loading}
        error={report.error}
        empty={report.data === null ? undefined : journals.length === 0}
        emptyText={emptyText(hasDates, Boolean(needle))}
      >
        <p className="bkMuted">
          {journals.length} {journals.length === 1 ? "entry" : "entries"}, newest first.
        </p>
        {journals.map((journal) => (
          <section key={journal.id} className="rptJournal">
            <div className="acctHead">
              <b>
                ID {journal.id} · {journal.reference}
              </b>
              <span className="bkMuted">
                {shortDate(journal.entry_date)}
                {journal.posted_by ? ` · posted by ${journal.posted_by}` : ""}
              </span>
            </div>
            <JournalLines journal={journal} />
          </section>
        ))}
      </LoadState>
    </Card>
  );
}

function emptyText(hasDates: boolean, searched: boolean): string {
  if (!hasDates) return "Pick the dates.";
  return searched ? "No entries match." : "Nothing booked in these dates.";
}

function searchText(journal: ReportedJournal): string {
  const lines = journal.lines.map(
    (line) =>
      `${accountLabel({ code: line.account_code, name: line.account_name })} ${line.description} ` +
      money(line.debit_cents || line.credit_cents),
  );
  return [journal.id, journal.reference, money(journal.total_cents), ...lines].join(" ").toLowerCase();
}

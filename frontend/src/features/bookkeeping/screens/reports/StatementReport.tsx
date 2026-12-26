/** Profit and Loss, Balance Sheet or Trial Balance, laid out like Xero's. A click on an amount opens what is behind it. */

import { useState } from "react";
import { booksApi, type StatementColumn, type StatementKey, type StatementQuery, type StatementRow } from "../../api";
import { accountingAmount } from "../../format";
import { Card, ErrorNote, LoadState } from "../../ui";
import { useAction, useLoad } from "../../useLoad";
import { AccountTransactionsReport } from "./AccountTransactionsReport";
import {
  DAY_LAYOUTS,
  NO_COMPARISON,
  quickRange,
  RANGE_LAYOUTS,
  YEAR_TO_DATE,
  type Comparison,
  type DateRange,
} from "./reportDates";
import { ComparisonPicker, DatePicker, ExportButtons, LayoutButtons } from "./ReportToolbar";

/** Pixels a row moves in per level. */
const INDENT = 18;

interface OpenAmount {
  row: StatementRow & { account_id: number };
  column: StatementColumn;
}

export function StatementReport({ reportKey, isApprover }: { reportKey: StatementKey; isApprover: boolean }) {
  const [range, setRange] = useState<DateRange>(() => quickRange(YEAR_TO_DATE, new Date()));
  const [comparison, setComparison] = useState<Comparison>(NO_COMPARISON);
  const [open, setOpen] = useState<OpenAmount | null>(null);
  const download = useAction();

  const oneDay = reportKey !== "profit-and-loss";
  const asked: StatementQuery = {
    ...(oneDay ? { as_of: range.to } : { date_from: range.from, date_to: range.to }),
    compare: comparison.periods,
    by: comparison.by,
  };
  const hasDates = Boolean(range.to && (oneDay || range.from));
  const report = useLoad(
    () => (hasDates ? booksApi.statement(reportKey, asked) : Promise.resolve(null)),
    JSON.stringify([reportKey, asked]),
  );
  const statement = report.data;

  if (open) {
    return (
      <>
        <div>
          <button className="acctLink" onClick={() => setOpen(null)}>
            ‹ Back to {statement?.title}
          </button>
        </div>
        <AccountTransactionsReport
          accountId={open.row.account_id}
          dates={{ from: open.column.date_from, to: open.column.date_to }}
          isApprover={isApprover}
        />
      </>
    );
  }

  return (
    <Card title={statement?.title ?? "Report"} flow="B9 C">
      <div className="bkRow rptToolbar">
        <DatePicker range={range} oneDay={oneDay} onChange={setRange} />
        <ComparisonPicker comparison={comparison} onChange={setComparison} />
        <span style={{ flex: "1" }}></span>
        <ExportButtons
          busy={download.busy || !hasDates}
          onExport={(format) => download.run(() => booksApi.downloadStatement(reportKey, asked, format))}
        />
      </div>
      <LayoutButtons
        layouts={oneDay ? DAY_LAYOUTS : RANGE_LAYOUTS}
        onPick={(nextRange, nextComparison) => {
          setRange(nextRange);
          setComparison(nextComparison);
        }}
      />
      <ErrorNote text={download.error} />
      {hasDates ? null : <p className="bkMuted">Pick the dates.</p>}
      <LoadState loading={report.loading} error={report.error} empty={!statement}>
        {statement ? (
          <div className="rptScroll wide-table">
            <div className="rptTitle">
              <b>{statement.title}</b>
              <div className="bkMuted">{statement.period} · cash basis</div>
            </div>
            <table className="bkTable rptTable">
              <thead>
                <tr>
                  <th>Account</th>
                  {reportKey === "trial-balance" ? <th>Account type</th> : null}
                  {statement.columns.map((column) => (
                    <th key={column.label} className="num">
                      {column.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {statement.rows.map((row, index) => (
                  <Row
                    key={index}
                    row={row}
                    columns={statement.columns}
                    withType={reportKey === "trial-balance"}
                    onOpen={(column) => setOpen({ row: row as OpenAmount["row"], column })}
                  />
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </LoadState>
    </Card>
  );
}

function Row({
  row,
  columns,
  withType,
  onOpen,
}: {
  row: StatementRow;
  columns: StatementColumn[];
  withType: boolean;
  onOpen: (column: StatementColumn) => void;
}) {
  return (
    <tr className={`rpt-${row.kind}`}>
      <td style={{ paddingLeft: `${10 + row.level * INDENT}px` }}>
        {row.code ? <span className="rptCode">{row.code}</span> : null}
        {row.label}
      </td>
      {withType ? <td className="bkMuted">{row.account_type}</td> : null}
      {columns.map((column, index) => {
        const cents = row.amounts[index] ?? null;
        return (
          <td key={column.label} className="num">
            {row.account_id !== null && cents !== null ? (
              <button
                className="acctLink"
                aria-label={`${row.label}, ${column.label}: ${accountingAmount(cents)}`}
                onClick={() => onOpen(column)}
              >
                {accountingAmount(cents)}
              </button>
            ) : (
              accountingAmount(cents)
            )}
          </td>
        );
      })}
    </tr>
  );
}

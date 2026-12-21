// Performance › Fees and expenses: everything booked, next to the period before, and how much of sales it takes.

import { useLoad } from "../bookkeeping/useLoad";
import { ExpensesCard } from "./ExpensesCard";
import { MissingNote } from "./MissingNote";
import { compareAccounts } from "./breakdownLogic";
import type { DateRange } from "./dateRange";
import { NO_EXPENSES } from "./missingData";
import { Figure, Problem, type PageProps } from "./page";
import { loadExpenses, type ExpenseRow } from "./performanceApi";
import { money, salesBetween, total } from "./salesLogic";

const sumOf = (rows: ExpenseRow[]) => rows.reduce((sum, row) => sum + row.amount_cents, 0);

function loadBoth(range: DateRange, before: DateRange | null) {
  return Promise.all([
    loadExpenses(range.from, range.to),
    before ? loadExpenses(before.from, before.to) : Promise.resolve([]),
  ]);
}

export function FeesPage({ sales, check, range, before, openBooks }: PageProps) {
  const loaded = useLoad(() => loadBoth(range, before), `${range.from} ${range.to}`);
  if (check.booked_expenses === 0) return <MissingNote missing={NO_EXPENSES} openBooks={openBooks} />;
  if (!loaded.data) return <Problem error={loaded.error} />;

  const [now, earlier] = loaded.data;
  const current = salesBetween(sales, range);
  const spent = sumOf(now);
  const sold = total(current, "sales");
  return (
    <>
      <Problem error={loaded.error} />
      <div className="perf-figure-row">
        <Figure label="Booked" value={money(spent)} hint="fees and expenses, without the cost of cards" />
        <Figure
          label="Out of every $1 sold"
          value={sold ? money(spent / (sold / 100), true) : "—"}
          hint="goes to fees and expenses"
        />
        <Figure
          label="Per card sold"
          value={current.length ? money(spent / current.length, true) : "—"}
          hint="fees and expenses ÷ cards sold"
        />
        {before && earlier.length ? (
          <Figure label="Period before" value={money(sumOf(earlier))} hint={before.label} />
        ) : null}
      </div>
      <div className="perf-columns">
        <ExpensesCard rows={now} dates={range.label} check={check} openBooks={openBooks} />
        {earlier.length ? <Compared now={now} earlier={earlier} /> : null}
      </div>
    </>
  );
}

function Compared({ now, earlier }: { now: ExpenseRow[]; earlier: ExpenseRow[] }) {
  const accounts = compareAccounts(now, earlier);
  return (
    <section className="card">
      <div className="lbl">Against the period before</div>
      {accounts.length === 0 ? <div className="perf-empty">Nothing booked in either period.</div> : null}
      {accounts.length ? (
        <div className="perf-table">
          <table>
            <thead>
              <tr>
                <th>Account</th>
                <th>Now</th>
                <th>Before</th>
                <th>Change</th>
              </tr>
            </thead>
            <tbody>
              {accounts.map((account) => {
                const more = account.cents - account.beforeCents;
                return (
                  <tr key={account.id}>
                    <td>{account.name}</td>
                    <td>{money(account.cents)}</td>
                    <td>{money(account.beforeCents)}</td>
                    <td className={more > 0 ? "perf-loss" : ""}>
                      {more > 0 ? "+" : ""}
                      {money(more)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  );
}

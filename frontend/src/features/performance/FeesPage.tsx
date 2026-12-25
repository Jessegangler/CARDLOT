// Performance › Fees and expenses: everything booked, next to the period before, and how much of sales it takes.
// Selling fees that are not booked yet come from the inventory sheet's sales. Every box shows even with nothing to count.

import { useLoad } from "../bookkeeping/useLoad";
import { AvoidableCosts } from "./AvoidableCosts";
import { ExpensesCard } from "./ExpensesCard";
import { compareAccounts, unbookedFees, usualExpensesNotIn } from "./breakdownLogic";
import type { DateRange } from "./dateRange";
import { Figure, Problem, type PageProps } from "./page";
import { loadExpenses, type ExpenseRow } from "./performanceApi";
import { money, salesBetween, total } from "./salesLogic";

const SHEET_NOTE =
  "Selling fees come from your inventory spreadsheet until they are booked in Bookkeeping. The other expenses fill in " +
  "once they are booked. The cost of cards is not in here.";

const sumOf = (rows: ExpenseRow[]) => rows.reduce((sum, row) => sum + row.amount_cents, 0);

function loadBoth(range: DateRange, before: DateRange | null) {
  return Promise.all([
    loadExpenses(range.from, range.to),
    before ? loadExpenses(before.from, before.to) : Promise.resolve([]),
  ]);
}

export function FeesPage({ sales, check, range, before, openBooks }: PageProps) {
  const loaded = useLoad(() => loadBoth(range, before), `${range.from} ${range.to}`);
  if (!loaded.data) return <Problem error={loaded.error} />;

  const [bookedNow, bookedEarlier] = loaded.data;
  const booked = [...bookedNow, ...bookedEarlier];
  const current = salesBetween(sales, range);
  const fromSheet = unbookedFees(current, booked);
  const now = [...bookedNow, ...fromSheet, ...usualExpensesNotIn(booked)];
  const earlier = before ? [...bookedEarlier, ...unbookedFees(salesBetween(sales, before), booked)] : [];
  const spent = sumOf(now);
  const sold = total(current, "sales");
  return (
    <>
      <Problem error={loaded.error} />
      <div className="perf-figure-row">
        <Figure label="Total" value={money(spent)} hint="fees and expenses, without the cost of cards" />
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
        <Figure
          label="Period before"
          value={before ? money(sumOf(earlier)) : "—"}
          hint={before?.label ?? "all time has nothing before it"}
        />
      </div>
      <div className="perf-columns even">
        <ExpensesCard
          rows={now}
          dates={range.label}
          check={check}
          openBooks={openBooks}
          note={fromSheet.length ? SHEET_NOTE : undefined}
        />
        <Compared now={now} earlier={before ? earlier : null} />
      </div>
      <AvoidableCosts />
    </>
  );
}

/** ``earlier`` is null for "All time", which has no period before it. */
function Compared({ now, earlier }: { now: ExpenseRow[]; earlier: ExpenseRow[] | null }) {
  const accounts = earlier ? compareAccounts(now, earlier) : [];
  const nothing = earlier ? "Nothing booked in either period." : "All time has nothing before it to compare with.";
  return (
    <section className="card">
      <div className="lbl">Against the period before</div>
      {accounts.length === 0 ? <div className="perf-empty">{nothing}</div> : null}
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

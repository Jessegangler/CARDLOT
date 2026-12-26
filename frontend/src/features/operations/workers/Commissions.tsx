// What workers with a commission earned in a month (#434). A report to pay from: it pays nobody.

import { useState } from "react";
import { useLoad } from "../../bookkeeping/useLoad";
import { formatCents } from "../../inventory/purchase/purchaseLogic";
import { todayLocal } from "../../performance/dateRange";
import { loadCommissions } from "./workersApi";

function lastDay(month: string): string {
  const [year, number] = month.split("-").map(Number);
  return `${month}-${String(new Date(year, number, 0).getDate()).padStart(2, "0")}`;
}

/** `version`: another one means that somebody on the list was changed. */
export function Commissions({ version }: { version: number }) {
  const [month, setMonth] = useState(() => todayLocal().slice(0, 7));
  const list = useLoad(() => loadCommissions(`${month}-01`, lastDay(month)), `${month} ${version}`);
  if (list.error) {
    return (
      <div role="alert" className="purchase-error">
        {list.error}
      </div>
    );
  }
  if (!list.data?.length) return null;
  return (
    <section className="card workers-box" aria-label="Commission">
      <div className="workers-row">
        <b>Commission</b>
        <input
          className="in"
          type="month"
          aria-label="Month"
          value={month}
          onChange={(event) => (event.target.value ? setMonth(event.target.value) : undefined)}
        />
      </div>
      <div className="wide-table">
        <table className="purchase-lines">
          <thead>
            <tr>
              <th>Worker</th>
              <th className="amount">Sales</th>
              <th className="amount">Sold for</th>
              <th className="amount">Part</th>
              <th className="amount">Commission</th>
            </tr>
          </thead>
          <tbody>
            {list.data.map((each) => (
              <tr key={each.worker_id}>
                <td>{each.name}</td>
                <td className="amount">{each.sales}</td>
                <td className="amount">{formatCents(each.sold_cents)}</td>
                <td className="amount">{each.basis_points / 100}%</td>
                <td className="amount">
                  <b>{formatCents(each.earned_cents)}</b>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="workers-note">
        Counts the booked sales saved with their own login, less refunds, without tax and shipping. Sales that come in
        by themselves, such as eBay&apos;s, are nobody&apos;s. This pays nobody: pay it with the payroll, or log a
        payment.
      </div>
    </section>
  );
}

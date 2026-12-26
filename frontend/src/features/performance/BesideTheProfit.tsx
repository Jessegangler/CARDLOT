// Money that people take for a cost or for income, and that is neither: next to the profit, not in it (#330).

import { collectsSalesTax } from "../../lib/salesTax";
import type { MonthBeside } from "./performanceApi";
import { money } from "./salesLogic";

export function BesideTheProfit({ months }: { months: MonthBeside[] }) {
  const total = (of: (month: MonthBeside) => number) =>
    money(
      months.reduce((sum, month) => sum + of(month), 0),
      true,
    );
  const rows = [
    {
      label: "Spent on new cards",
      amount: total((month) => month.new_cards_cents),
      why: "Cards not sold yet are stock, not a cost. They count in the month they sell. Grading added to a card's cost is in here too.",
    },
    ...(collectsSalesTax()
      ? [
          {
            label: "Sales tax collected",
            amount: total((month) => month.sales_tax_cents),
            why: "It belongs to the state. It is neither income nor a cost.",
          },
        ]
      : []),
    {
      label: "Taken out by the owners",
      amount: total((month) => month.draws_cents),
      why: "Owners taking out money is not a cost of the business.",
    },
    {
      label: "Income tax",
      amount: "",
      why: "Not a cost of the business: the three owners each pay it themselves, on their share of the profit.",
    },
  ];
  return (
    <section className="card">
      <div className="lbl">Next to it, not in it</div>
      {rows.map((row) => (
        <div key={row.label} className="kept-beside">
          <span>
            <b>{row.label}</b>
            <span>{row.why}</span>
          </span>
          <b>{row.amount}</b>
        </div>
      ))}
    </section>
  );
}

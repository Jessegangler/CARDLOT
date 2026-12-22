// The lines from what we sold down to what we kept, one column per month, usual month or total. "Running the business"
// opens to its categories.

import { useState } from "react";
import { biggestFirst, monthName, type Category, type KeptYear, type Lines } from "./keptLogic";
import { money } from "./salesLogic";

export interface KeptColumn {
  key: string;
  label: string;
  /** The month its heading opens. */
  month?: string;
  /** A usual month has only the lines that differ. */
  lines: Partial<Lines>;
  of: (category: Category) => number;
}

interface KeptTableProps {
  year: KeptYear;
  columns: KeptColumn[];
  openMonth: (month: string) => void;
  openAccount: (accountId: number) => void;
  openFees: () => void;
}

const LINES: { key: keyof Lines; label: string; cost?: true; className?: string }[] = [
  { key: "sold", label: "We sold", className: "kept-strong" },
  { key: "cardCost", label: "What those cards cost", cost: true },
  { key: "selling", label: "Selling fees and shipping", cost: true },
  { key: "left", label: "Left from the cards", className: "kept-strong kept-sum" },
  { key: "running", label: "Running the business", cost: true },
  { key: "otherIncome", label: "Other income" },
  { key: "kept", label: "What we kept", className: "kept-strong kept-sum kept-result" },
];

export function KeptTable({ year, columns, openMonth, openAccount, openFees }: KeptTableProps) {
  const [open, setOpen] = useState(false);
  const hasOther = columns.some((column) => column.lines.otherIncome);
  return (
    <div className="kept-scroll">
      <table className="kept-table">
        <thead>
          <tr>
            <td />
            {columns.map(({ key, label, month }) => (
              <th key={key} scope="col">
                {month ? (
                  <button className="acctLink" aria-label={`Open ${monthName(month)}`} onClick={() => openMonth(month)}>
                    {label}
                  </button>
                ) : (
                  label
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {LINES.filter((line) => line.key !== "otherIncome" || hasOther).map((line) => (
            <LineRows key={line.key} line={line} columns={columns} open={open} toggle={() => setOpen(!open)}>
              {line.key === "running" && open ? <Categories {...{ year, columns, openAccount, openFees }} /> : null}
            </LineRows>
          ))}
        </tbody>
      </table>
    </div>
  );
}

interface LineRowsProps {
  line: (typeof LINES)[number];
  columns: KeptColumn[];
  open: boolean;
  toggle: () => void;
  children: React.ReactNode;
}

function LineRows({ line, columns, open, toggle, children }: LineRowsProps) {
  return (
    <>
      <tr className={line.className}>
        <th scope="row">
          {line.key === "running" ? (
            <button className="kept-open" aria-expanded={open} onClick={toggle}>
              {line.label} <span aria-hidden="true">{open ? "▾" : "▸"}</span>
            </button>
          ) : (
            line.label
          )}
        </th>
        {columns.map((column) => {
          const cents = column.lines[line.key];
          return <Amount key={column.key} cents={cents === undefined ? undefined : line.cost ? -cents : cents} />;
        })}
      </tr>
      {children}
    </>
  );
}

function Categories({ year, columns, openAccount, openFees }: Omit<KeptTableProps, "openMonth">) {
  // The month beside its usual month, or for a year its total alone.
  const main = columns.find((column) => column.key === "month") ?? columns[columns.length - 1];
  const usual = columns.find((column) => column.key === "usual");
  const rows = biggestFirst(
    year.running.map((category) => ({ category, cents: main.of(category), usual: usual?.of(category) ?? 0 })),
  );
  return (
    <>
      {rows.map(({ category }) => (
        <tr key={category.accountId} className="kept-category">
          <th scope="row">
            <button className="acctLink" onClick={() => openAccount(category.accountId)}>
              {category.name}
            </button>
          </th>
          {columns.map((column) => (
            <Amount key={column.key} cents={-column.of(category)} />
          ))}
        </tr>
      ))}
      <tr className="kept-category">
        <th scope="row">
          {rows.length ? null : <span>Nothing booked. </span>}
          <button className="acctLink" onClick={openFees}>
            Compare in Fees and expenses
          </button>
        </th>
        <td colSpan={columns.length} />
      </tr>
    </>
  );
}

function Amount({ cents }: { cents: number | undefined }) {
  return (
    <td className={cents && cents < 0 ? "minus" : ""}>{cents === undefined ? "" : cents ? money(cents, true) : "—"}</td>
  );
}

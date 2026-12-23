// The rows of the Sales tab. They work like the inventory database's (cards/CardTable.tsx): the card's picture follows
// the mouse, also while scrolling, and a click opens Card details out of the row, which it flies back into.

import { useCallback, useRef, useState, type ReactNode } from "react";
import { dayLabel } from "../performance/dateRange";
import type { Sale } from "../performance/performanceApi";
import { groupOf, money } from "../performance/salesLogic";
import { CardDetails } from "./cards/CardDetails";
import { CardPeek, peekRow } from "./cards/CardPeek";
import { sportIcon } from "./cards/cardEditLogic";
import { landOn } from "./cards/cardMotion";
import { nextSaleSort, type SaleSort, type SaleSortKey } from "./salesTableLogic";

interface Column {
  key: SaleSortKey;
  label: string;
  className?: string;
  cell: (sale: Sale) => ReactNode;
}

const COLUMNS: Column[] = [
  {
    key: "sport",
    label: "Sport",
    cell: ({ sport }) =>
      sport ? (
        <span className="card-table-ball" role="img" aria-label={sport} title={sport}>
          {sportIcon(sport)}
        </span>
      ) : null,
  },
  {
    key: "description",
    label: "Card title",
    className: "card-table-title",
    cell: (sale) => (
      <>
        {sale.description}
        <small>{sale.serial}</small>
      </>
    ),
  },
  { key: "sold_date", label: "Sold", cell: (sale) => dayLabel(sale.sold_date, true) },
  { key: "channel", label: "Channel", cell: (sale) => groupOf(sale, "channel") },
  {
    key: "price_cents",
    label: "Sold price",
    className: "card-table-number",
    cell: (sale) => money(sale.price_cents, true),
  },
  {
    key: "net_cents",
    label: "After fees",
    className: "card-table-number",
    cell: (sale) => (sale.fees_known ? money(sale.net_cents, true) : <span title="Fees not known yet">—</span>),
  },
  { key: "cost_cents", label: "Cost", className: "card-table-number", cell: (sale) => money(sale.cost_cents, true) },
  { key: "profit_cents", label: "Profit", className: "card-table-number", cell: (sale) => <Profit sale={sale} /> },
  {
    key: "days_to_sell",
    label: "Days to sell",
    className: "card-table-number",
    cell: (sale) => (sale.days_to_sell === null ? "—" : `${sale.days_to_sell} d`),
  },
];

function Profit({ sale }: { sale: Sale }) {
  return (
    <span className={sale.profit_cents < 0 ? "sale-profit loss" : "sale-profit"}>
      {money(sale.profit_cents, true)}
      {sale.fees_known ? null : <small>before fees</small>}
    </span>
  );
}

const keyOf = (sale: Sale) => `${sale.card_id} ${sale.sold_date}`;

interface SalesTableProps {
  sales: Sale[];
  sort: SaleSort;
  changeSort: (sort: SaleSort) => void;
  /** A card was changed in Card details. */
  onSaved: () => void;
}

export function SalesTable({ sales, sort, changeSort, onSaved }: SalesTableProps) {
  const [opened, setOpened] = useState<Sale | null>(null);
  const rowRefs = useRef(new Map<string, HTMLTableRowElement>());
  const openedRow = useCallback(() => (opened ? (rowRefs.current.get(keyOf(opened)) ?? null) : null), [opened]);
  const spotOf = useCallback(() => openedRow()?.getBoundingClientRect() ?? null, [openedRow]);
  const closeDetails = () => {
    landOn(openedRow());
    setOpened(null);
  };
  return (
    <>
      <div className="card-table-scroll">
        <table>
          <thead>
            <tr>
              {COLUMNS.map(({ key, label, className }) => (
                <th key={key} className={className}>
                  <button className="card-table-sort" onClick={() => changeSort(nextSaleSort(sort, key))}>
                    {label}
                    {sort.key === key ? (sort.ascending ? " ▲" : " ▼") : ""}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sales.map((sale) => (
              <tr
                key={keyOf(sale)}
                ref={(row) => {
                  if (row) rowRefs.current.set(keyOf(sale), row);
                  else rowRefs.current.delete(keyOf(sale));
                }}
                className="tr"
                onClick={() => setOpened(sale)}
                {...peekRow({ title: sale.description, sport: sale.sport })}
              >
                {COLUMNS.map(({ key, label, className, cell }) => (
                  <td
                    key={key}
                    className={className}
                    data-label={key === "description" || key === "sport" ? undefined : label}
                  >
                    {cell(sale)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {opened ? (
        <CardDetails cardId={opened.card_id} onClose={closeDetails} onSaved={onSaved} spotOf={spotOf} />
      ) : (
        <CardPeek />
      )}
    </>
  );
}

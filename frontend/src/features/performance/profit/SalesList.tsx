// A scrolling list of sales. Each row shows its card's picture and opens the card (cards/cardLink.ts).

import { useState } from "react";
import { cardLink } from "../../inventory/cards/cardLink";
import { dayLabel } from "../dateRange";
import type { Sale } from "../performanceApi";
import { groupOf, money, total } from "../salesLogic";
import { ORDERS, inOrder, type Order } from "./profitLogic";

interface Props {
  title: string;
  sales: Sale[];
  none: string;
}

export function SalesList({ title, sales, none }: Props) {
  const [order, setOrder] = useState<Order>("most");
  const profit = total(sales, "profit");
  return (
    <section className="card">
      <div className="perf-card-head">
        <div className="lbl">
          {title} ({sales.length})
        </div>
        <b className={profit < 0 ? "perf-loss" : undefined}>{money(profit)}</b>
      </div>
      <div className="perf-splits profit-choices">
        {ORDERS.map(({ key, label }) => (
          <button
            key={key}
            className={key === order ? "chip perf-split on" : "chip perf-split"}
            aria-pressed={key === order}
            onClick={() => setOrder(key)}
          >
            {label}
          </button>
        ))}
      </div>
      {/* A new key starts a new order at the top of the list. */}
      <div key={order} className="profit-list">
        {sales.length === 0 ? <div className="perf-empty">{none}</div> : null}
        <SaleRows sales={inOrder(sales, order)} />
      </div>
    </section>
  );
}

export function SaleRows({ sales }: { sales: Sale[] }) {
  return sales.map((sale) => (
    <button
      key={`${sale.card_id} ${sale.sold_date}`}
      className="profit-sale"
      {...cardLink({ id: sale.card_id, title: sale.description, sport: sale.sport })}
    >
      <span className="perf-sale-card">
        <b>{sale.description}</b>
        <span>
          {dayLabel(sale.sold_date, true)} · {groupOf(sale, "lot")}
          {sale.days_to_sell === null ? "" : ` · sold in ${sale.days_to_sell} d`}
        </span>
      </span>
      <span className="perf-sale-money">
        <b className={sale.profit_cents < 0 ? "perf-loss" : undefined}>{money(sale.profit_cents, true)}</b>
        <span>
          cost {money(sale.cost_cents, true)}, sold {money(sale.price_cents, true)}
          {sale.fees_known ? "" : ", before fees"}
        </span>
      </span>
    </button>
  ));
}

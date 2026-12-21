// In the right column, under the highlights and headlines: the last few cards sold, with price and profit,
// newest first.
// BACKEND (issue to follow): GET /api/sales/recent?limit=6 ->
//   [{sale_id, sold_date, channel, serial, description, price_cents, net_cents, cost_cents, profit_cents}]
// where net is after fees and profit = net - cost. Until it exists the rows come from the mockup data.

import type { Item } from "../../app/types";
import { useCardPeek } from "../inventory/cards/CardPeek";
import "./home.css";

export function RecentSales({ sales }: { sales: Item[] }) {
  const peek = useCardPeek();
  return (
    <section className="card">
      <div className="recent-sales-head">
        <div className="lbl">Recent sales</div>
        <span className="recent-sales-note">price · profit</span>
      </div>
      {sales.length === 0 ? <div className="recent-sales-empty">No sales yet.</div> : null}
      {sales.map((sale, index) => (
        <div
          key={index}
          className={index === 0 ? "recent-sale latest" : "recent-sale"}
          {...peek.on({ title: String(sale.title), sport: String(sale.sport ?? "") })}
        >
          <span className="recent-sale-title">{sale.title}</span>
          <span className="recent-sale-row">
            <span className="recent-sale-when">
              {sale.when} ·{" "}
              <span className={`recent-sale-channel channel-${String(sale.channelKey)}`}>{sale.channel}</span>
            </span>
            <span className="recent-sale-money">
              <span className="recent-sale-price">{sale.price}</span>
              <span className={sale.loss ? "recent-sale-profit loss" : "recent-sale-profit"}>{sale.profit}</span>
            </span>
          </span>
        </div>
      ))}
      {peek.picture}
    </section>
  );
}

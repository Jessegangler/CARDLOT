// In the right column, under the highlights and headlines: the last few cards sold, with price and profit,
// newest first. The same sales Performance shows.

import { useLoad } from "../bookkeeping/useLoad";
import { cardLink, useCardSaved } from "../inventory/cards/cardLink";
import { BEGINNING, dayLabel } from "../performance/dateRange";
import { loadSales, type Sale } from "../performance/performanceApi";
import { groupOf, money } from "../performance/salesLogic";
import "./home.css";

const SHOWN = 6;

export function RecentSales({ today }: { today: string }) {
  const sales = useLoad(() => loadSales(BEGINNING, today), today);
  useCardSaved(sales.reload);
  // The server sends the oldest first.
  const latest = (sales.data ?? []).slice(-SHOWN).reverse();
  return (
    <section className="card" aria-label="Recent sales">
      <div className="recent-sales-head">
        <div className="lbl">Recent sales</div>
        <span className="recent-sales-note">price · profit</span>
      </div>
      {latest.length === 0 ? (
        <div className="recent-sales-empty">{sales.error || (sales.loading ? "Loading…" : "No sales yet.")}</div>
      ) : null}
      {latest.map((sale, index) => (
        <SaleRow key={`${sale.card_id} ${sale.sold_date}`} sale={sale} latest={index === 0} />
      ))}
    </section>
  );
}

function SaleRow({ sale, latest }: { sale: Sale; latest: boolean }) {
  const loss = sale.profit_cents < 0;
  return (
    <div
      className={latest ? "recent-sale latest" : "recent-sale"}
      {...cardLink({ id: sale.card_id, title: sale.description, sport: sale.sport })}
    >
      <span className="recent-sale-title">{sale.description}</span>
      <span className="recent-sale-row">
        <span className="recent-sale-when">
          {dayLabel(sale.sold_date)} ·{" "}
          <span className={`recent-sale-channel channel-${sale.channel}`}>{groupOf(sale, "channel")}</span>
        </span>
        <span className="recent-sale-money">
          <span className="recent-sale-price">{money(sale.price_cents, true)}</span>
          <span className={loss ? "recent-sale-profit loss" : "recent-sale-profit"}>
            {loss ? "" : "+"}
            {money(sale.profit_cents, true)} {sale.fees_known ? "profit" : "before fees"}
          </span>
        </span>
      </span>
    </div>
  );
}

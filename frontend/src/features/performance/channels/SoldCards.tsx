// A list of sold cards on the Channels page, with the figure it is sorted by. Hovering a row shows the card's picture,
// and clicking it opens the card (inventory/cards/cardLink.ts).

import { cardLink } from "../../inventory/cards/cardLink";
import { dayLabel } from "../dateRange";
import type { Sale } from "../performanceApi";
import { groupOf, money } from "../salesLogic";
import { channelColor, inOrder, type CardOrder } from "./channelLogic";

interface Props {
  sales: Sale[];
  order: CardOrder;
  /** Marks each card with its channel's colour, for a list that mixes channels. */
  showChannel?: boolean;
}

export function SoldCards({ sales, order, showChannel }: Props) {
  return (
    <div className="perf-drawer-rows">
      {inOrder(sales, order).map((sale) => (
        <button
          key={sale.card_id}
          className="channel-sale"
          {...cardLink({ id: sale.card_id, title: sale.description, sport: sale.sport })}
        >
          <span className="perf-sale-card">
            <b>
              {showChannel ? (
                <i
                  className="channel-swatch"
                  title={groupOf(sale, "channel")}
                  style={{ background: channelColor(groupOf(sale, "channel")) }}
                />
              ) : null}
              {sale.description}
            </b>
            <span>
              {dayLabel(sale.sold_date)}
              {showChannel ? ` · ${groupOf(sale, "channel")}` : ""}
              {sale.days_to_sell === null ? "" : ` · sold in ${sale.days_to_sell} days`}
            </span>
          </span>
          <span className="perf-sale-money">
            <b>{money(sale.price_cents, true)}</b>
            <Figure sale={sale} order={order} />
          </span>
        </button>
      ))}
    </div>
  );
}

function Figure({ sale, order }: { sale: Sale; order: CardOrder }) {
  if (order === "cost") return <span>cost {money(sale.cost_cents, true)}</span>;
  if (order === "fees") {
    return <span>{sale.fees_known ? `fees ${money(sale.price_cents - sale.net_cents, true)}` : "fees not known"}</span>;
  }
  return (
    <span className={sale.profit_cents < 0 ? "perf-loss" : undefined}>profit {money(sale.profit_cents, true)}</span>
  );
}

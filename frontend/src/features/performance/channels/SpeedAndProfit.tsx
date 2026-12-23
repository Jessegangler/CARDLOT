// One dot per card sold: how long it took to sell against what it earned. Clicking a dot opens the card.

import { cardLink } from "../../inventory/cards/cardLink";
import type { Sale } from "../performanceApi";
import { groupOf, metricOf, money, show } from "../salesLogic";
import { ChannelLegend, type ChannelPicks } from "./ChannelLegend";
import { PlotScale } from "./ChannelTrend";
import { channelColor, feesMissing, placeOn, salesOn, scaleTicks } from "./channelLogic";

interface Props {
  /** Every channel's sales, for the averages beside the names. */
  sales: Sale[];
  picks: ChannelPicks;
}

export function SpeedAndProfit({ sales, picks }: Props) {
  const { picked } = picks;
  const shown = picked.length ? sales.filter((sale) => picked.includes(groupOf(sale, "channel"))) : sales;
  const dots = shown.flatMap((sale) => (sale.days_to_sell === null ? [] : [{ sale, days: sale.days_to_sell }]));
  const profits = scaleTicks(dots.map(({ sale }) => sale.profit_cents));
  const days = scaleTicks(dots.map((dot) => dot.days));
  const average = (channel: string) => {
    const sold = salesOn(sales, channel);
    return sold.length
      ? `${show("days", metricOf(sold, "days", 1))}, ${show("average", metricOf(sold, "average", 1))} a card${feesMissing(sold) ? " before missing fees" : ""}`
      : "no sales";
  };
  return (
    <section className="card">
      <div className="lbl">How fast it sold and what it earned</div>
      <p className="perf-note">
        Every dot is a card. Higher earned more, further left sold faster. Click a dot to open its card.
      </p>
      <ChannelLegend picks={picks} note={average} />
      {dots.length === 0 ? (
        <div className="perf-empty">None of these cards has a purchase date, so there are no days to count.</div>
      ) : (
        <>
          <div className="channel-plot">
            <PlotScale ticks={profits} text={(value) => money(value)} />
            {dots.map(({ sale, days: held }) => {
              const left = placeOn(days, held);
              return (
                <button
                  key={sale.card_id}
                  // The same cards are in the lists under a picked channel, so the keyboard skips the dots.
                  tabIndex={-1}
                  className={left > 50 ? "channel-dot sale left" : "channel-dot sale"}
                  style={{
                    left: `${left}%`,
                    bottom: `${placeOn(profits, sale.profit_cents)}%`,
                    background: channelColor(groupOf(sale, "channel")),
                  }}
                  aria-label={`Open ${sale.description}`}
                  data-tip={`${sale.description}\n${groupOf(sale, "channel")}: ${show("days", held)}, ${money(sale.profit_cents, true)} profit`}
                  {...cardLink({ id: sale.card_id, title: sale.description, sport: sale.sport })}
                />
              );
            })}
            {days.map((tick) => (
              <span key={tick} className="channel-day" style={{ left: `${placeOn(days, tick)}%` }}>
                {tick}
              </span>
            ))}
          </div>
          <div className="perf-note channel-axis">Days from buying to selling</div>
        </>
      )}
    </section>
  );
}

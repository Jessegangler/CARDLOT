// One line per channel over the chosen dates. Moving over the graph reads out every channel at that point, and clicking
// lists the cards sold then.

import { useState } from "react";
import { dayLabel, type Bucket } from "../dateRange";
import type { Sale } from "../performanceApi";
import { groupOf, show, salesBetween } from "../salesLogic";
import { ChannelLegend, ChannelName, type ChannelPicks } from "./ChannelLegend";
import { SoldCards } from "./SoldCards";
import { channelColor, placeOn, salesOn, scaleTicks, trend, type TrendMetric } from "./channelLogic";

const CHOICES: { key: TrendMetric; label: string }[] = [
  { key: "sales", label: "Sales" },
  { key: "profit", label: "Net profit" },
  { key: "cards", label: "Cards sold" },
];

/** With more points than this, only some get their date written under them. */
const MOST_DATES = 7;

interface Props {
  sales: Sale[];
  picks: ChannelPicks;
  unit: string;
  bars: Bucket[];
}

export function ChannelTrend({ sales, picks, unit, bars }: Props) {
  const channels = picks.picked.length ? picks.picked : picks.all;
  const [metric, setMetric] = useState<TrendMetric>("sales");
  const [at, setAt] = useState<number | null>(null);
  const [openFrom, setOpenFrom] = useState<string | null>(null);
  const lines = channels.map((channel) => ({ channel, values: trend(salesOn(sales, channel), bars, metric) }));
  const ticks = scaleTicks(lines.flatMap((line) => line.values));
  const across = (index: number) => (100 * (index + 0.5)) / bars.length;
  const up = (value: number) => placeOn(ticks, value);
  const everyDate = Math.ceil(bars.length / MOST_DATES);
  const open = bars.find((bar) => bar.from === openFrom);
  const openSales = open ? salesBetween(sales, open).filter((sale) => channels.includes(groupOf(sale, "channel"))) : [];
  const point = at === null ? undefined : bars[at];
  return (
    <section className="card">
      <div className="perf-card-head">
        <div className="lbl">
          {unit} by {unit}
        </div>
        <div className="perf-splits">
          {CHOICES.map(({ key, label }) => (
            <button
              key={key}
              className={key === metric ? "chip perf-split on" : "chip perf-split"}
              aria-pressed={key === metric}
              onClick={() => setMetric(key)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <p className="perf-note">Click a {unit} to list the cards sold in it.</p>
      <ChannelLegend picks={picks} />
      <div className="channel-plot" onMouseLeave={() => setAt(null)}>
        <PlotScale ticks={ticks} text={(value) => show(metric, value)} />
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          {lines.map(({ channel, values }) => (
            <polyline
              key={channel}
              points={values.map((value, index) => `${across(index)},${100 - up(value)}`).join(" ")}
              style={{ stroke: channelColor(channel) }}
            />
          ))}
        </svg>
        {lines.flatMap(({ channel, values }) =>
          values.map((value, index) =>
            index === at || bars.length === 1 ? (
              <i
                key={`${channel} ${bars[index].from}`}
                className="channel-dot"
                style={{ left: `${across(index)}%`, bottom: `${up(value)}%`, background: channelColor(channel) }}
              />
            ) : null,
          ),
        )}
        <div className="channel-columns">
          {bars.map((bar, index) => (
            <button
              key={bar.from}
              className={index === at || bar === open ? "on" : undefined}
              aria-pressed={bar === open}
              aria-label={`${bar.label}: ${lines.map((line) => `${line.channel} ${show(metric, line.values[index])}`).join(", ")}`}
              onMouseEnter={() => setAt(index)}
              onFocus={() => setAt(index)}
              onBlur={() => setAt(null)}
              onClick={() => setOpenFrom(bar === open ? null : bar.from)}
            >
              {index % everyDate === 0 ? <span>{bar.label}</span> : null}
            </button>
          ))}
        </div>
        {point && at !== null ? (
          <div className={at < bars.length / 2 ? "channel-tip" : "channel-tip left"} style={{ left: `${across(at)}%` }}>
            <b>{unit === "week" ? `Week of ${point.label}` : point.label}</b>
            {lines.map(({ channel, values }) => (
              <div key={channel}>
                <ChannelName channel={channel} />
                <b>{show(metric, values[at])}</b>
              </div>
            ))}
          </div>
        ) : null}
      </div>
      {open ? (
        <div className="channel-list fadeIn">
          <div className="perf-card-head">
            <b>
              {open.from === open.to ? dayLabel(open.from) : `${dayLabel(open.from)} – ${dayLabel(open.to)}`}:{" "}
              {openSales.length} sold
            </b>
            <button className="chip perf-split" onClick={() => setOpenFrom(null)}>
              Close
            </button>
          </div>
          {openSales.length ? (
            <SoldCards
              sales={openSales}
              order={metric === "cards" ? "newest" : metric === "sales" ? "price" : "profit"}
              showChannel
            />
          ) : (
            <div className="perf-empty">Nothing sold then.</div>
          )}
        </div>
      ) : null}
    </section>
  );
}

/** The lines behind a graph, with their amounts on the left. Zero is drawn stronger. */
export function PlotScale({ ticks, text }: { ticks: number[]; text: (value: number) => string }) {
  return ticks.map((tick) => (
    <span
      key={tick}
      className={tick === 0 ? "channel-line zero" : "channel-line"}
      style={{ bottom: `${placeOn(ticks, tick)}%` }}
    >
      <span>{text(tick)}</span>
    </span>
  ));
}

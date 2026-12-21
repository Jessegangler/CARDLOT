// The chosen figure split by lot, channel or sport. Clicking a slice shows only that group on the whole page.

import { useState } from "react";
import { MissingNote, type OpenBooks } from "./MissingNote";
import { missingSplit, type Missing } from "./missingData";
import type { Sale } from "./performanceApi";
import { SPLITS, show, slices, type ChartMetric, type Split } from "./salesLogic";

const COLORS = ["#1f4fd1", "#d7263d", "#f5b301", "#1f9d55", "#0e7c86", "#7c3aed", "#6b7a99"];
const CENTER = 110;
const OUTER = 100;
const INNER = 62;

function ringPath(start: number, end: number): string {
  const point = (radius: number, turn: number) => {
    const angle = 2 * Math.PI * turn - Math.PI / 2;
    return `${(CENTER + radius * Math.cos(angle)).toFixed(2)} ${(CENTER + radius * Math.sin(angle)).toFixed(2)}`;
  };
  // An arc cannot end where it starts, so a full circle stops just short.
  const stop = Math.min(end, start + 0.9999);
  const large = stop - start > 0.5 ? 1 : 0;
  return (
    `M ${point(OUTER, start)} A ${OUTER} ${OUTER} 0 ${large} 1 ${point(OUTER, stop)} ` +
    `L ${point(INNER, stop)} A ${INNER} ${INNER} 0 ${large} 0 ${point(INNER, start)} Z`
  );
}

interface SplitDonutProps {
  title: string;
  metric: ChartMetric;
  sales: Sale[];
  missing: Missing | null;
  openBooks: OpenBooks;
  filterBy: (split: Split, group: string) => void;
}

export function SplitDonut({ title, metric, sales, missing, openBooks, filterBy }: SplitDonutProps) {
  const [split, setSplit] = useState<Split>("lot");
  const [hovered, setHovered] = useState<string | null>(null);
  const parts = slices(sales, split, metric).map((slice, index, all) => ({
    ...slice,
    color: COLORS[index % COLORS.length],
    start: all.slice(0, index).reduce((turn, earlier) => turn + earlier.share, 0),
  }));
  const unnamed = missingSplit(split, sales);
  const focus = parts.find((part) => part.label === hovered);
  const whole = parts.reduce((value, part) => value + part.value, 0);
  const handlers = (part: (typeof parts)[number]) => ({
    onMouseEnter: () => setHovered(part.label),
    onMouseLeave: () => setHovered(null),
    onClick: () => (part.canFilter ? filterBy(split, part.label) : undefined),
  });
  return (
    <section className="card">
      <div className="perf-card-head">
        <div className="lbl">{title} split by</div>
        <div className="perf-splits">
          {SPLITS.map(({ key, label }) => (
            <button
              key={key}
              className={key === split ? "chip perf-split on" : "chip perf-split"}
              aria-pressed={key === split}
              onClick={() => setSplit(key)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {missing ? <MissingNote missing={missing} openBooks={openBooks} /> : null}
      {!missing && parts.length === 0 ? <div className="perf-empty">Nothing to split for these dates.</div> : null}
      {!missing && parts.length ? (
        <div className="perf-donut">
          <svg viewBox="0 0 220 220" width="220" height="220" role="img" aria-label={`${title} by ${split}`}>
            {parts.map((part) => (
              <path
                key={part.label}
                d={ringPath(part.start, part.start + part.share)}
                fill={part.color}
                opacity={focus && focus !== part ? 0.35 : 1}
                {...handlers(part)}
              />
            ))}
            <text x="110" y="102" textAnchor="middle" className="perf-donut-value">
              {show(metric, focus?.value ?? whole)}
            </text>
            <text x="110" y="124" textAnchor="middle" className="perf-donut-note">
              {focus ? `${Math.round(100 * focus.share)}%` : "total"}
            </text>
          </svg>
          <div className="perf-legend">
            {parts.map((part) => (
              <button key={part.label} className={part === focus ? "on" : ""} {...handlers(part)}>
                <span>
                  <i style={{ background: part.color }} />
                  {part.label}
                </span>
                <b>{Math.round(100 * part.share)}%</b>
              </button>
            ))}
            <div className="perf-note">Click a slice to filter the whole page by it.</div>
          </div>
        </div>
      ) : null}
      {!missing && unnamed ? <MissingNote missing={unnamed} openBooks={openBooks} /> : null}
    </section>
  );
}

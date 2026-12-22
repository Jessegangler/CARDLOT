// The two boxes at the top of Home: current listings and total sales, each with a ring that splits the total by
// channel and bars beside it. Mock figures for now.
// BACKEND (home stats): GET /api/home/summary?period=90d -> {listings: {ebay, whatnot}, impressions: {ebay, whatnot,
// youtube}, sales_cents: {ebay, whatnot, direct}, goal: {month, target_cents, sold_cents}}.

import type { ReactNode } from "react";
import "./home.css";

interface Part {
  label: string;
  value: number;
  color: string;
}

const LISTINGS: Part[] = [
  { label: "eBay", value: 25, color: "#1f4fd1" },
  { label: "Whatnot", value: 31, color: "#f2b705" },
];
const IMPRESSIONS: Part[] = [
  { label: "eBay", value: 240000, color: "#1f4fd1" },
  { label: "Whatnot", value: 120000, color: "#f2b705" },
  { label: "YouTube", value: 2590, color: "#d7263d" },
];
const SALES: Part[] = [
  { label: "eBay", value: 214000, color: "#1f4fd1" },
  { label: "Whatnot", value: 78000, color: "#f2b705" },
  { label: "Direct and shows", value: 33000, color: "#1f9d55" },
];
/** Weekly sales over the last 13 weeks, in cents, oldest first. */
const WEEKS = [9000, 14000, 11000, 22000, 18000, 26000, 15000, 31000, 24000, 29000, 35000, 27000, 64000];
const GOAL = { month: "December", targetCents: 100000, soldCents: 124000 };

const dollars = (cents: number) => `$${Math.round(cents / 100).toLocaleString("en-US")}`;
const compact = (n: number) => (n >= 1000 ? `${Math.round(n / 1000).toLocaleString("en-US")}K` : String(n));

/** A ring split into the parts, with the total in the middle. */
function Ring({ parts, middle, under }: { parts: Part[]; middle: string; under: string }) {
  const total = parts.reduce((sum, part) => sum + part.value, 0) || 1;
  const radius = 42;
  const around = 2 * Math.PI * radius;
  const lengths = parts.map((part) => (part.value / total) * around);
  // Where each arc starts: the lengths of the arcs before it.
  const starts = lengths.map((_, index) => lengths.slice(0, index).reduce((sum, length) => sum + length, 0));
  return (
    <svg className="home-ring" viewBox="0 0 120 120" role="img" aria-label={`${middle} ${under}`}>
      <circle cx="60" cy="60" r={radius} fill="none" stroke="var(--track)" strokeWidth="16" />
      {parts.map((part, index) => (
        <circle
          key={part.label}
          cx="60"
          cy="60"
          r={radius}
          fill="none"
          stroke={part.color}
          strokeWidth="16"
          strokeDasharray={`${Math.max(0, lengths[index] - 2)} ${around}`}
          strokeDashoffset={-starts[index]}
          transform="rotate(-90 60 60)"
        />
      ))}
      <text x="60" y="62" textAnchor="middle" className="home-ring-number" fontSize={middle.length > 4 ? 21 : 28}>
        {middle}
      </text>
      <text x="60" y="80" textAnchor="middle" className="home-ring-under">
        {under}
      </text>
    </svg>
  );
}

/** Labelled bars, the longest full width. */
function Bars({ parts, show }: { parts: Part[]; show: (value: number) => string }) {
  const most = Math.max(1, ...parts.map((part) => part.value));
  return (
    <div className="home-bars">
      {parts.map((part) => (
        <div key={part.label} className="home-bar">
          <span className="home-bar-label">
            <i style={{ background: part.color }} />
            {part.label}
          </span>
          <span className="home-bar-track">
            <span style={{ width: `${Math.max(2, (100 * part.value) / most)}%`, background: part.color }} />
          </span>
          <b>{show(part.value)}</b>
        </div>
      ))}
    </div>
  );
}

/** `impressions` is the live eBay, Whatnot and YouTube block (OutsideImpressions); the mock bars stand in without it. */
export function ListingsBox({ impressions }: { impressions?: ReactNode }) {
  return (
    <section className="card home-stat home-box">
      <div className="home-box-head">
        <span>Current listings</span>
        <span className="home-box-tag">Live</span>
      </div>
      <div className="home-stat-top">
        <Ring parts={LISTINGS} middle={String(LISTINGS.reduce((sum, part) => sum + part.value, 0))} under="listed" />
        <Bars parts={LISTINGS} show={String} />
      </div>
      <div className="lbl home-stat-sub">Impressions, last 90 days</div>
      {impressions ?? <Bars parts={IMPRESSIONS} show={compact} />}
    </section>
  );
}

export function SalesBox() {
  const total = SALES.reduce((sum, part) => sum + part.value, 0);
  const most = Math.max(...WEEKS);
  const goalShare = Math.min(100, (100 * GOAL.soldCents) / GOAL.targetCents);
  return (
    <section className="card home-stat home-box">
      <div className="home-box-head">
        <span>Total sales</span>
        <span className="home-box-tag">90 days</span>
      </div>
      <div className="home-stat-top">
        <Ring parts={SALES} middle={dollars(total)} under="sold" />
        <Bars parts={SALES} show={dollars} />
      </div>
      <div className="lbl home-stat-sub">Week by week</div>
      <div className="home-weeks" role="img" aria-label="Sales each week for the last 13 weeks">
        {WEEKS.map((cents, index) => (
          <span
            key={index}
            title={dollars(cents)}
            className={index === WEEKS.length - 1 ? "home-week now" : "home-week"}
            style={{ height: `${Math.max(4, (100 * cents) / most)}%` }}
          />
        ))}
      </div>
      <div className="lbl home-stat-sub">{GOAL.month} goal</div>
      <div className="home-goal">
        <span style={{ width: `${goalShare}%` }} />
      </div>
      <div className="home-goal-text">
        {dollars(GOAL.soldCents)} of {dollars(GOAL.targetCents)}
        {GOAL.soldCents >= GOAL.targetCents ? " · goal hit" : ""}
      </div>
    </section>
  );
}

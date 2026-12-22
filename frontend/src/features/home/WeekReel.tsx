// "This week": a slideshow under Who's keeping up that cycles through what the partners did this week (bought,
// listed, sold, shipped). Click a slide to open the page it happened on (operations/history/historyLinks.ts).
// Pauses while the pointer is over it; the dots and arrows jump to a slide. Mock-up for now.
// BACKEND (this week): GET /api/activity?since=<monday> -> [{who, action, what, amount_cents, at}], from audit_log.

import { useEffect, useState } from "react";
import { areaInfo, linkFor, type AppLink } from "../operations/history/historyLinks";
import "./home.css";

interface Moment {
  who: "Jesse" | "Lucas" | "Jaren";
  action: string;
  what: string;
  extra: string;
  when: string;
  /** The History area it belongs to, which decides the page a click opens. */
  area: string;
  /** The card's serial, when there is one: the click opens that card. */
  serial?: string;
}

const COLORS = { Jesse: "#d7263d", Lucas: "#1f4fd1", Jaren: "#1f9d55" };

const WEEK: Moment[] = [
  {
    who: "Lucas",
    area: "Purchases",
    action: "bought",
    what: "2024 Prizm Jayden Daniels RC Silver",
    extra: "$45",
    when: "Mon",
  },
  {
    who: "Jaren",
    area: "Shipping",
    serial: "CL-000413",
    action: "shipped",
    what: "2025 Topps Chrome Ben Rice RC",
    extra: "to Ohio",
    when: "Mon",
  },
  {
    who: "Jesse",
    area: "Bookkeeping",
    action: "posted",
    what: "eBay payout 7574684084",
    extra: "$212.40",
    when: "Tue",
  },
  {
    who: "Lucas",
    area: "Listings",
    serial: "CL-000560",
    action: "listed",
    what: "2025 Finest Cooper Flagg Refractor",
    extra: "$89.99",
    when: "Wed",
  },
  {
    who: "Jaren",
    area: "Sales",
    serial: "CL-000451",
    action: "sold",
    what: "2023 Prizm Victor Wembanyama",
    extra: "$185",
    when: "Thu",
  },
  {
    who: "Lucas",
    area: "Purchases",
    action: "bought a lot of",
    what: "54 cards at the Saginaw show",
    extra: "$590",
    when: "Sat",
  },
];

const SECONDS = 4;

export function WeekReel({ goTo }: { goTo: (link: AppLink) => void }) {
  const [shown, setShown] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused) return;
    const timer = window.setInterval(() => setShown((index) => (index + 1) % WEEK.length), SECONDS * 1000);
    return () => window.clearInterval(timer);
  }, [paused]);

  const moment = WEEK[shown];
  const step = (by: number) => setShown((shown + by + WEEK.length) % WEEK.length);
  return (
    <section
      className="card week-reel"
      aria-roledescription="slideshow"
      aria-label="This week"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      <div className="week-reel-head">
        <span className="keeping-up-title">This week</span>
        <span className="lbl">
          {shown + 1} of {WEEK.length}
        </span>
      </div>
      <button
        key={shown}
        className="week-reel-slide"
        aria-live="polite"
        style={{ borderLeftColor: COLORS[moment.who] }}
        onClick={() => goTo(linkFor(moment.area, moment.serial ?? ""))}
      >
        <span className="week-reel-icon" aria-hidden="true">
          {areaInfo(moment.area).icon}
        </span>
        <div>
          <div className="week-reel-line">
            <b style={{ color: COLORS[moment.who] }}>{moment.who}</b> {moment.action}
          </div>
          <div className="week-reel-what">{moment.what}</div>
          <div className="week-reel-extra">
            {moment.extra} · {moment.when}
            <span className="week-reel-open">Open {areaInfo(moment.area).opens} ›</span>
          </div>
        </div>
      </button>
      <div className="week-reel-controls">
        <button className="week-reel-arrow" aria-label="Previous" onClick={() => step(-1)}>
          ‹
        </button>
        {WEEK.map((item, index) => (
          <button
            key={index}
            className={index === shown ? "week-reel-dot on" : "week-reel-dot"}
            aria-label={`${item.who} ${item.action} ${item.what}`}
            aria-current={index === shown}
            onClick={() => setShown(index)}
          />
        ))}
        <button className="week-reel-arrow" aria-label="Next" onClick={() => step(1)}>
          ›
        </button>
      </div>
      <div className="keeping-up-note">Mock-up with made-up activity.</div>
    </section>
  );
}

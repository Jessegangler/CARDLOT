// "This week": a slideshow under Who's keeping up that cycles through every step the partners took in the last
// seven days, read from the business history (state.hist, the same log as Operations › History). One person
// repeating one step within the hour is one slide ("Lucas listed 10 cards"). Click a slide to open the page it
// happened on (operations/history/historyLinks.ts). Pauses while the pointer is over it; dots and arrows jump.
// BACKEND (this week): GET /api/activity?since=<7 days ago>, from audit_log.

import { useEffect, useState } from "react";
import { areaInfo, linkFor, type AppLink } from "../operations/history/historyLinks";
import { groupEvents, timeLabel, type HistoryEvent } from "../operations/history/historyLogic";
import "./home.css";

const COLORS: Record<string, string> = { Jesse: "#d7263d", Lucas: "#1f4fd1", Jaren: "#1f9d55", CARDLOT: "#6b7486" };
/** Reminders and app housekeeping are in History, but they are not steps anyone took. */
const LEFT_OUT = new Set(["Notifications", "System", "Calendar"]);
const SECONDS = 4;
const MOST = 12;

function weekday(ts: string): string {
  const [year, month, day] = ts.slice(0, 10).split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString("en-US", { weekday: "short" });
}

/** The last seven days before the newest event, grouped, newest first. */
export function thisWeek(events: HistoryEvent[]) {
  const steps = events.filter((event) => !LEFT_OUT.has(event.cat) && !/^(Notification|Reminder) sent/.test(event.text));
  const newest = steps.reduce((latest, event) => (event.ts > latest ? event.ts : latest), "");
  if (!newest) return [];
  const [year, month, day] = newest.slice(0, 10).split("-").map(Number);
  const start = new Date(year, month - 1, day - 6);
  const pad = (n: number) => String(n).padStart(2, "0");
  const from = `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`;
  return groupEvents(steps.filter((event) => event.ts.slice(0, 10) >= from)).slice(0, MOST);
}

export function WeekReel({ events, goTo }: { events: HistoryEvent[]; goTo: (link: AppLink) => void }) {
  const slides = thisWeek(events);
  const [shown, setShown] = useState(0);
  const [paused, setPaused] = useState(false);
  const count = slides.length;

  useEffect(() => {
    if (paused || count < 2) return;
    const timer = window.setInterval(() => setShown((index) => (index + 1) % count), SECONDS * 1000);
    return () => window.clearInterval(timer);
  }, [paused, count]);

  if (count === 0) return null;
  const at = shown % count;
  const slide = slides[at];
  const info = areaInfo(slide.cat);
  const step = (by: number) => setShown((at + by + count) % count);
  const text = /^[A-Z][a-z]/.test(slide.text) ? slide.text[0].toLowerCase() + slide.text.slice(1) : slide.text;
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
          {at + 1} of {count}
        </span>
      </div>
      <button
        key={slide.id}
        className="week-reel-slide"
        aria-live="polite"
        style={{ borderLeftColor: COLORS[slide.who] ?? "var(--line)" }}
        onClick={() => goTo(linkFor(slide.cat, slide.events.length > 1 ? "" : slide.text))}
      >
        <span className="week-reel-icon" aria-hidden="true">
          {info.icon}
        </span>
        <div>
          <div className="week-reel-what">
            <b style={{ color: COLORS[slide.who] ?? "var(--ink)" }}>{slide.who}</b> {text}
          </div>
          <div className="week-reel-extra">
            {weekday(slide.ts)} {timeLabel(slide.ts)}
            <span className="week-reel-open">Open {info.opens} ›</span>
          </div>
        </div>
      </button>
      <div className="week-reel-controls">
        <button className="week-reel-arrow" aria-label="Previous" onClick={() => step(-1)}>
          ‹
        </button>
        {slides.map((item, index) => (
          <button
            key={item.id}
            className={index === at ? "week-reel-dot on" : "week-reel-dot"}
            aria-label={`${item.who}: ${item.text}`}
            aria-current={index === at}
            onClick={() => setShown(index)}
          />
        ))}
        <button className="week-reel-arrow" aria-label="Next" onClick={() => step(1)}>
          ›
        </button>
      </div>
    </section>
  );
}

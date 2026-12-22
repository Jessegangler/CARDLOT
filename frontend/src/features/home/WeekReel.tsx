// "This week": a slideshow under Who's keeping up that cycles through every step the partners took in the last
// seven days, read from the server's audit log (operations/history/historyApi.ts), like Operations › History. One person
// repeating one step within the hour is one slide ("Lucas listed 10 cards"). Click a slide to open the page it
// happened on (operations/history/historyLinks.ts). Pauses while the pointer is over it; dots and arrows jump.

import { useEffect, useState } from "react";
import { useLoad } from "../bookkeeping/useLoad";
import { loadHistory } from "../operations/history/historyApi";
import { areaInfo, linkFor, type AppLink } from "../operations/history/historyLinks";
import { groupEvents, timeLabel, type HistoryEvent } from "../operations/history/historyLogic";
import { loadWeekReel } from "../operations/track/trackApi";
import { addDays, todayLocal } from "../performance/dateRange";
import "./home.css";

const COLORS: Record<string, string> = { Jesse: "#d7263d", Lucas: "#1f4fd1", Jaren: "#1f9d55", CARDLOT: "#6b7486" };
/** Signing in and app settings are in History, but they are not steps in the business. */
const LEFT_OUT = "System";
const SECONDS = 4;
const MOST = 12;
const DAYS = 7;
/** The most the server sends at once. */
const EVENTS_READ = 200;

function weekday(ts: string): string {
  const [year, month, day] = ts.slice(0, 10).split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString("en-US", { weekday: "short" });
}

/** Newest first, repeats grouped. ``areas`` empty: every area but System (Operations › What we track sets it). */
function slidesOf(events: HistoryEvent[], areas: string[]) {
  const shown = events.filter((event) => (areas.length ? areas.includes(event.cat) : event.cat !== LEFT_OUT));
  return groupEvents(shown).slice(0, MOST);
}

export function WeekReel({ goTo }: { goTo: (link: AppLink) => void }) {
  const today = todayLocal();
  const setting = useLoad(() => loadWeekReel().catch(() => ({ areas: [], days: DAYS, choices: [] })));
  const days = setting.data?.days ?? DAYS;
  const week = useLoad(() => loadHistory({ from: addDays(today, 1 - days) }, EVENTS_READ), `${today} ${days}`);
  const slides = slidesOf(week.data?.events ?? [], setting.data?.areas ?? []);
  const [shown, setShown] = useState(0);
  const [paused, setPaused] = useState(false);
  const count = slides.length;

  useEffect(() => {
    if (paused || count < 2) return;
    const timer = window.setInterval(() => setShown((index) => (index + 1) % count), SECONDS * 1000);
    return () => window.clearInterval(timer);
  }, [paused, count]);

  if (count === 0) {
    return (
      <section className="card week-reel home-box" aria-label="This week">
        <div className="home-box-head">
          <span>This week</span>
          <button className="btn2" style={{ fontSize: "11px" }} onClick={() => goTo({ screen: "ops", ops: "track" })}>
            What feeds this?
          </button>
        </div>
        <p className="week-reel-empty">
          {week.error ||
            (week.loading
              ? "Loading…"
              : `Nothing has been done in CARDLOT in the last ${days === DAYS ? "seven" : days} days.`)}
        </p>
      </section>
    );
  }
  const at = shown % count;
  const slide = slides[at];
  const info = areaInfo(slide.cat);
  const { cardShowId } = slide.events[0];
  const step = (by: number) => setShown((at + by + count) % count);
  const text = /^[A-Z][a-z]/.test(slide.text) ? slide.text[0].toLowerCase() + slide.text.slice(1) : slide.text;
  return (
    <section
      className="card week-reel home-box"
      aria-roledescription="slideshow"
      aria-label="This week"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      <div className="home-box-head">
        <span>This week</span>
        <button
          className="btn2"
          style={{ fontSize: "11px" }}
          onClick={(event) => {
            event.stopPropagation();
            goTo({ screen: "ops", ops: "track" });
          }}
        >
          What feeds this?
        </button>
        <span className="home-box-tag">
          {at + 1} of {count}
        </span>
      </div>
      <button
        key={slide.id}
        className="week-reel-slide"
        aria-live="polite"
        style={{ borderLeftColor: COLORS[slide.who] ?? "var(--line)" }}
        onClick={() => goTo(linkFor(slide.cat, slide.events.length > 1 ? "" : slide.text, cardShowId))}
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
            <span className="week-reel-open">Open {cardShowId ? "Event" : info.opens} ›</span>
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

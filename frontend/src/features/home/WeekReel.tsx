// "This week": a slideshow under Who's keeping up that cycles through every step the partners took in the last
// seven days (useWeekSlides.ts). One person repeating one step within the hour is one slide ("Lucas listed 10 cards"). Click a slide to open the page it
// happened on (operations/history/historyLinks.ts). Pauses while the pointer is over it; dots and arrows jump.

import { useEffect, useState } from "react";
import { areaInfo, linkFor, type AppLink } from "../operations/history/historyLinks";
import "./home.css";
import { useWeekSlides, whatOf, whenOf } from "./useWeekSlides";

const COLORS: Record<string, string> = { Jesse: "#d7263d", Lucas: "#1f4fd1", Jaren: "#1f9d55", CARDLOT: "#6b7486" };
const SECONDS = 4;

export function WeekReel({ goTo }: { goTo: (link: AppLink) => void }) {
  const { slides, emptyText } = useWeekSlides();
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
        <p className="week-reel-empty">{emptyText}</p>
      </section>
    );
  }
  const at = shown % count;
  const slide = slides[at];
  const info = areaInfo(slide.cat);
  const { cardShowId } = slide.events[0];
  const step = (by: number) => setShown((at + by + count) % count);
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
            <b style={{ color: COLORS[slide.who] ?? "var(--ink)" }}>{slide.who}</b> {whatOf(slide)}
          </div>
          <div className="week-reel-extra">
            {whenOf(slide)}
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

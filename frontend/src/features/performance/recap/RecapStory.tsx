// One recap, full screen, a slide at a time: click, or use the arrow keys. Escape or a click outside closes it.

import { useEffect, useRef, useState } from "react";
import type { Goals, Sale } from "../performanceApi";
import type { Period } from "../periods";
import { money } from "../salesLogic";
import { buildRecap, periodName, type GoalResult } from "./recapLogic";
import type { MonthBar } from "./yearSlides";
import "./recap.css";

const CONFETTI_PIECES = 36;
/** Steps through the width without a pattern the eye can see. */
const CONFETTI_SPREAD = 61.8;

interface RecapStoryProps {
  period: Period;
  /** Every sale on record, so the recap can compare with the period before. */
  sales: Sale[];
  goals: Goals;
  close: () => void;
  /** Called when the last slide is reached: the recap was watched. */
  watched: () => void;
}

export function RecapStory({ period, sales, goals, close, watched }: RecapStoryProps) {
  const slides = buildRecap(period, sales, goals);
  const last = slides.length - 1;
  const [index, setIndex] = useState(0);
  const slide = slides[index];
  const nextButton = useRef<HTMLButtonElement>(null);
  const back = () => setIndex((now) => Math.max(0, now - 1));
  const next = () => (index === last ? close() : setIndex(index + 1));

  useEffect(() => nextButton.current?.focus(), []);
  useEffect(() => {
    if (index === last) watched();
  }, [index, last, watched]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
      if (event.key === "ArrowLeft") setIndex((now) => Math.max(0, now - 1));
      if (event.key === "ArrowRight") setIndex((now) => Math.min(last, now + 1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close, last]);

  return (
    <div className="recap-backdrop" onClick={close}>
      <div
        className={`recap recap-${slide.key}`}
        role="dialog"
        aria-modal="true"
        aria-label={`Recap of ${periodName(period)}`}
        onClick={(event) => event.stopPropagation()}
      >
        {slide.confetti ? <Confetti key={`confetti ${slide.key}`} /> : null}
        <div className="recap-top">
          <div className="recap-steps" aria-hidden="true">
            {slides.map((one, position) => (
              <span key={one.key} className={position <= index ? "on" : ""} />
            ))}
          </div>
          <button className="recap-close" aria-label="Close the recap" onClick={close}>
            ×
          </button>
        </div>
        <div
          key={slide.key}
          className={slide.months ? "recap-slide recap-year-months" : "recap-slide"}
          aria-live="polite"
        >
          <div className="recap-icon" aria-hidden="true">
            {slide.icon}
          </div>
          <div className="recap-kicker">{slide.kicker}</div>
          <h2 className={slide.headline.length > 24 ? "recap-headline long" : "recap-headline"}>{slide.headline}</h2>
          {slide.figures ? (
            <div className="recap-figures">
              {slide.figures.map((figure) => (
                <div key={figure.label}>
                  <b>{figure.value}</b>
                  <span>{figure.label}</span>
                </div>
              ))}
            </div>
          ) : null}
          {slide.goals?.map((goal) => (
            <GoalBar key={goal.label} goal={goal} />
          ))}
          {slide.months ? <MonthBars months={slide.months} /> : null}
          <p>{slide.text}</p>
        </div>
        <div className="recap-buttons">
          <button className="recap-back" onClick={back} disabled={index === 0}>
            Back
          </button>
          <button ref={nextButton} className="recap-next" onClick={next}>
            {index === last ? "Done" : "Next"}
          </button>
        </div>
      </div>
    </div>
  );
}

function GoalBar({ goal }: { goal: GoalResult }) {
  return (
    <div className="recap-goal">
      <div>
        <b>
          {goal.label}
          {goal.reached ? " ✓" : ""}
        </b>
        <span>
          {goal.value} of {goal.target} · {goal.percent}%
        </span>
      </div>
      <div className="recap-goal-track">
        <span className={goal.reached ? "reached" : ""} style={{ width: `${Math.min(100, goal.percent)}%` }} />
      </div>
    </div>
  );
}

/** One bar a month, against the best one. Pointing at a bar tells its figure. */
function MonthBars({ months }: { months: MonthBar[] }) {
  const most = Math.max(...months.map((month) => month.cents));
  return (
    <ol className="recap-months" aria-label="Sales by month">
      {months.map(({ label, cents, best }) => (
        <li key={label} className={best ? "best" : ""} title={`${label}: ${money(cents)}`}>
          <span className="recap-month-bar" aria-hidden="true">
            <span style={{ height: `${(100 * cents) / most}%` }} />
          </span>
          <span aria-label={`${label}: ${money(cents)}`}>{label.slice(0, 3)}</span>
        </li>
      ))}
    </ol>
  );
}

function Confetti() {
  return (
    <div className="recap-confetti" aria-hidden="true">
      {Array.from({ length: CONFETTI_PIECES }, (_, piece) => (
        <i
          key={piece}
          style={{ left: `${(piece * CONFETTI_SPREAD) % 100}%`, animationDelay: `${(piece % 12) * 0.12}s` }}
        />
      ))}
    </div>
  );
}

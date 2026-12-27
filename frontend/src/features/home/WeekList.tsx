// "This week" on a phone or tablet: the team's latest steps as a short list, under the people who took them. Pressing one
// opens the page it happened on. The desktop has a slideshow of the same steps (WeekReel.tsx).

import { areaInfo, linkFor, type AppLink } from "../operations/history/historyLinks";
import type { TeamMember } from "../../lib/team";
import "./home.css";
import { useWeekSlides, whatOf, whenOf } from "./useWeekSlides";

const SHOWN = 4;

export function WeekList({ team, goTo }: { team: TeamMember[]; goTo: (link: AppLink) => void }) {
  const { slides, emptyText } = useWeekSlides();
  return (
    <section className="card week-list" aria-label="This week">
      <div className="week-list-head">
        <h3 className="lbl">This week</h3>
        <button className="home-link" onClick={() => goTo({ screen: "ops", ops: "track" })}>
          What feeds this?
        </button>
      </div>
      {slides.length ? null : <p className="home-stat-note">{emptyText}</p>}
      {slides.slice(0, SHOWN).map((slide) => {
        const { cardShowId } = slide.events[0];
        return (
          <button
            key={slide.id}
            className="week-list-step"
            onClick={() => goTo(linkFor(slide.cat, slide.events.length > 1 ? "" : slide.text, cardShowId))}
          >
            <span aria-hidden="true">{areaInfo(slide.cat).icon}</span>
            <span className="week-list-what">
              <b style={{ color: team.find((person) => person.name === slide.who)?.color }}>{slide.who}</b>{" "}
              {whatOf(slide)}
            </span>
            <span className="week-list-when">{whenOf(slide)}</span>
          </button>
        );
      })}
      {slides.length > SHOWN ? (
        <button className="home-link" onClick={() => goTo({ screen: "ops", ops: "history" })}>
          Everything in History ›
        </button>
      ) : null}
    </section>
  );
}

// Home on a phone or tablet, in the order a day goes: what is up, my own to-dos and notes, the team with how it keeps up
// and what it did this week, and then the figures and everything to look at. The desktop is in HomeView.tsx.

import { uses } from "../../lib/features";
import { Fragment, type ReactNode } from "react";
import type { Item, ViewModel } from "../../app/types";
import { useLoad } from "../bookkeeping/useLoad";
import { CalendarShowButtons } from "../calendar/CalendarShowButtons";
import { ShowsToWrapUp } from "../events/ShowsToWrapUp";
import type { LostCard } from "../inventory/returns/lostCardsApi";
import { ShowsWithoutDrive } from "../operations/mileage/ShowsWithoutDrive";
import { loadScoreboard } from "../operations/track/trackApi";
import { dayLabel, todayLocal } from "../performance/dateRange";
import { Problem } from "../performance/page";
import type { RecapNotesState } from "../performance/recap/useRecapNotes";
import { ChangeHome } from "./ChangeHome";
import { ComingUp } from "./ComingUp";
import "./home.css";
import type { BoxId } from "./homeBoxes";
import { HomeShortcuts } from "./HomeShortcuts";
import { splitTeam, type HomeMember } from "./homeTeam";
import { NoteFilters } from "./NoteFilters";
import { PersonBoard } from "./PersonBoard";
import { RecentSales } from "./RecentSales";
import { SideDecor } from "./SideDecor";
import { TeamTabs } from "./TeamTabs";
import { UpNext } from "./UpNext";
import type { ScreenSize } from "../../lib/useScreenSize";
import { can } from "../../lib/whoIsIn";
import { WeekList } from "./WeekList";

interface HomeCompactProps {
  v: ViewModel;
  size: ScreenSize;
  members: HomeMember[];
  recaps: RecapNotesState;
  lost: LostCard[];
  shows: (box: BoxId) => boolean;
  /** Which boxes are above and under the figures, in order (homeBoxes.ts). */
  places: string[][];
  /** The boxes both layouts have, made in HomeView.tsx. */
  parts: {
    greeting: ReactNode;
    setup: ReactNode;
    dates: ReactNode;
    figures: ReactNode;
    sabo: ReactNode;
    headlines: ReactNode;
  };
}

export function HomeCompact({ v, size, members, recaps, lost, shows, places, parts }: HomeCompactProps) {
  const today = todayLocal();
  const month = today.slice(0, 7);
  const scores = useLoad(() => loadScoreboard(month), month);
  const [above, under] = places;
  const boards = { todos: shows("todos"), notes: shows("notes") };
  const { mine, others } = splitTeam(boards.todos || boards.notes ? members : []);
  const shownScores = shows("keeping_up") ? (scores.data ?? []) : [];
  const next: Item | undefined = v.upcoming?.[0];
  const board = (member: HomeMember) => (
    <PersonBoard
      key={member.id}
      {...{ member, recaps, lost, size }}
      shows={boards}
      openRecap={v.openRecap}
      score={shownScores.find((score) => score.owner === member.id)}
    />
  );
  const upNext = next ? (
    <div className="home-next">
      <UpNext next={next} />
      {next.show ? <CalendarShowButtons show={next.show} viewer={v.me} /> : null}
    </div>
  ) : null;
  const week = <WeekList team={members} goTo={v.goTo} />;
  // Right after the boards, "This week" belongs to the team.
  const isWeekWithTeam = others.length > 0 && above.indexOf("week") === above.indexOf("boards") + 1;
  const boxes: Record<string, ReactNode> = {
    // First of all, it stands with what is to be wrapped up.
    next: above[0] === "next" ? null : upNext,
    boards: (
      <>
        {boards.notes ? <NoteFilters filters={v.noteFilters} /> : null}
        {mine ? board(mine) : null}
        {others.length ? (
          <Part title="The team">
            {shows("keeping_up") ? <Problem error={scores.error} /> : null}
            <TeamTabs members={others} scores={shownScores} shows={boards}>
              {board}
            </TeamTabs>
            {isWeekWithTeam ? week : null}
          </Part>
        ) : null}
      </>
    ),
    week: isWeekWithTeam ? null : (
      <Part title="This week" isPlain>
        {week}
      </Part>
    ),
    calendar: (
      <Part title="Calendar" isPlain>
        {shows("calendar") ? (
          <div className="card">
            <ComingUp v={v} />
          </div>
        ) : null}
        {shows("shortcuts") ? <HomeShortcuts /> : null}
      </Part>
    ),
    sales: (
      <Part title="Sales" isPlain>
        <RecentSales today={today} />
      </Part>
    ),
    news: (
      <Part title="News" isPlain>
        <div className="card">{parts.headlines}</div>
      </Part>
    ),
    sabo: parts.sabo,
  };
  // On a tablet the calendar and the sales go side by side, when nothing stands between them.
  const isPair = Math.abs(under.indexOf("calendar") - under.indexOf("sales")) === 1 && under.includes("sales");
  const areSideBySide = isPair && under.includes("calendar");
  const jumps = {
    boards: others.length ? "The team" : null,
    week: isWeekWithTeam ? null : "This week",
    calendar: shows("calendar") ? "Calendar" : null,
    sales: "Sales",
    news: "News",
  } as Record<string, string | null>;
  const placesToJump = [...above, "figures", ...under].map((id) => (id === "figures" ? "Figures" : jumps[id]));
  return (
    <main className={`home-compact home-${size}`}>
      <div className="home-hello">
        {parts.greeting}
        <span className="home-hello-day">{weekdayOf(today)}</span>
      </div>
      {parts.setup}
      <JumpTo places={placesToJump.filter((place) => place != null)} />
      <div className="home-alerts">
        <ShowsToWrapUp v={v} />
        {uses("mileage") && can("see_mileage") ? <ShowsWithoutDrive /> : null}
        <Problem error={recaps.error} />
        {above[0] === "next" ? upNext : null}
      </div>
      {above.map((id) => (
        <Fragment key={id}>{boxes[id]}</Fragment>
      ))}
      <Part title="Figures" beside={parts.dates}>
        {parts.figures}
      </Part>
      <div className="home-more">
        {under.map((id) => (
          <div key={id} className={areSideBySide && (id === "calendar" || id === "sales") ? "" : "home-wide"}>
            {boxes[id]}
          </div>
        ))}
      </div>
      {/* Down here: the first screen of a phone is for today's work. */}
      <ChangeHome home={v.homeSettings ?? null} changed={v.changeHomeSettings} />
      {shows("pictures") ? <SideDecor side="left" /> : null}
    </main>
  );
}

/** "Thursday, Dec 24" */
function weekdayOf(day: string): string {
  const [year, month, date] = day.split("-").map(Number);
  return `${new Date(year, month - 1, date).toLocaleDateString("en-US", { weekday: "long" })}, ${dayLabel(day)}`;
}

const partId = (title: string) => `home-${title.toLowerCase().replace(/ /g, "-")}`;

/** Straight to a part further down, so nothing below today's work is a long scroll away. */
function JumpTo({ places }: { places: string[] }) {
  const jump = (title: string) => {
    const part = document.getElementById(partId(title));
    part?.scrollIntoView({ block: "start" });
    part?.focus({ preventScroll: true });
  };
  return (
    <nav className="home-jump" aria-label="On this page">
      {places.map((title) => (
        <button key={title} onClick={() => jump(title)}>
          {title}
        </button>
      ))}
    </nav>
  );
}

interface PartProps {
  title: string;
  beside?: ReactNode;
  /** What is in it already shows its own heading. */
  isPlain?: boolean;
  children: ReactNode;
}

function Part({ title, beside, isPlain, children }: PartProps) {
  return (
    <section id={partId(title)} className="home-part" aria-label={title} tabIndex={-1}>
      {isPlain ? null : (
        <div className="home-part-head">
          <h2 className="h2">{title}</h2>
          {beside}
        </div>
      )}
      {children}
    </section>
  );
}

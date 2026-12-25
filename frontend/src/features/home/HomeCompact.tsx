// Home on a phone or tablet, in the order a day goes: what is up, my own to-dos and notes, the team with how it keeps up
// and what it did this week, and then the figures and everything to look at. The desktop is in HomeView.tsx.

import { uses } from "../../lib/features";
import type { ReactNode } from "react";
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
import { ComingUp } from "./ComingUp";
import "./home.css";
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
  /** The boxes both layouts have, made in HomeView.tsx. */
  parts: { greeting: ReactNode; dates: ReactNode; figures: ReactNode; sabo: ReactNode; headlines: ReactNode };
}

export function HomeCompact({ v, size, members, recaps, lost, parts }: HomeCompactProps) {
  const today = todayLocal();
  const month = today.slice(0, 7);
  const seesSales = can("see_cost");
  const scores = useLoad(() => loadScoreboard(month), month);
  // Without to-dos and notes nobody has a board (#492), and "This week" stands alone.
  const { mine, others } = splitTeam(uses("todos") ? members : []);
  const next: Item | undefined = v.upcoming?.[0];
  const teamTitle = others.length ? "The team" : "This week";
  const board = (member: HomeMember) => (
    <PersonBoard
      key={member.id}
      member={member}
      recaps={recaps}
      lost={lost}
      openRecap={v.openRecap}
      size={size}
      score={scores.data?.find((score) => score.owner === member.id)}
    />
  );
  return (
    <main className={`home-compact home-${size}`}>
      <div className="home-hello">
        {parts.greeting}
        <span className="home-hello-day">{weekdayOf(today)}</span>
      </div>
      <JumpTo places={[teamTitle, "Figures", "Calendar", ...(seesSales ? ["Sales"] : []), "News"]} />
      <div className="home-alerts">
        <ShowsToWrapUp v={v} />
        {uses("mileage") && can("see_mileage") ? <ShowsWithoutDrive /> : null}
        <Problem error={recaps.error} />
        {next ? (
          <div className="home-next">
            <UpNext next={next} />
            {next.show ? <CalendarShowButtons show={next.show} viewer={v.me} /> : null}
          </div>
        ) : null}
      </div>
      {uses("todos") ? <NoteFilters filters={v.noteFilters} /> : null}
      {mine ? board(mine) : null}
      <Part title={teamTitle} isPlain={!others.length}>
        <Problem error={scores.error} />
        {others.length ? (
          <TeamTabs members={others} scores={scores.data ?? []}>
            {board}
          </TeamTabs>
        ) : null}
        {can("see_books") ? <WeekList team={members} goTo={v.goTo} /> : null}
      </Part>
      <Part title="Figures" beside={parts.dates}>
        {parts.figures}
      </Part>
      <div className="home-more">
        <Part title="Calendar" isPlain>
          <div className="card">
            <ComingUp v={v} />
          </div>
          <HomeShortcuts />
        </Part>
        {seesSales ? (
          <Part title="Sales" isPlain>
            <RecentSales today={today} />
          </Part>
        ) : null}
        <Part title="News" isPlain>
          <div className="card">{parts.headlines}</div>
        </Part>
      </div>
      {parts.sabo}
      <SideDecor side="left" />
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

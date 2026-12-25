// Ported from the clickable mockup ("CARDLOT app: rough UI mockup").
// Home: per-person to-do lists and sticky notes, figures, highlights. This file loads what Home needs and draws the
// desktop; HomeCompact.tsx puts the same parts in another order for phones and tablets (docs/home-layout.md).
// The view only renders; every value and handler comes from the view model (v).

import { uses } from "../../lib/features";
import { Fragment, useState } from "react";
import "./home.css";
import type { Item, ViewProps } from "../../app/types";
import { css } from "../../lib/css";
import { ShowsToWrapUp } from "../events/ShowsToWrapUp";
import { ShowsWithoutDrive } from "../operations/mileage/ShowsWithoutDrive";
import { useLoad } from "../bookkeeping/useLoad";
import { loadLostCards } from "../inventory/returns/lostCardsApi";
import { DateRangePicker } from "../performance/DateRangePicker";
import { firstRange, todayLocal } from "../performance/dateRange";
import { Problem } from "../performance/page";
import { useRecapNotes } from "../performance/recap/useRecapNotes";
import { ComingUp } from "./ComingUp";
import { Headlines } from "./Headlines";
import { HomeCompact } from "./HomeCompact";
import { HomeShortcuts } from "./HomeShortcuts";
import { MOST_OPEN_BOARDS, splitTeam, type HomeMember } from "./homeTeam";
import { KeepingUp } from "./KeepingUp";
import { NoteFilters } from "./NoteFilters";
import { OutsideImpressions } from "./OutsideImpressions";
import { notConnected, outsideHighlights } from "./outsideNews";
import { ownHighlights, saboTips } from "./ownNews";
import { useOwnFigures } from "./useOwnFigures";
import { RecentSales } from "./RecentSales";
import { HomeStatsRow } from "./HomeStatsRow";
import { SaboBanner } from "./SaboBanner";
import { SideDecor } from "./SideDecor";
import { TeamTabs } from "./TeamTabs";
import { TodoCard } from "./TodoCard";
import { TrashCan } from "./TrashCan";
import { UpNext } from "./UpNext";
import { CalendarShowButtons } from "../calendar/CalendarShowButtons";
import "../calendar/calendar.css";
import { useScreenSize } from "../../lib/useScreenSize";
import { can } from "../../lib/whoIsIn";
import { useOutsideNow } from "./useOutsideNow";
import { WeekReel } from "./WeekReel";

export function HomeView({ v }: ViewProps) {
  const today = todayLocal();
  // The dates only change Total sales: listings are always now, and each impressions line names its own dates.
  const [range, setRange] = useState(() => firstRange(today));
  const outside = useOutsideNow();
  const own = useOwnFigures(today);
  const highlights = [...(own.data ? ownHighlights(own.data, today) : []), ...outsideHighlights(outside)];
  const recaps = useRecapNotes();
  const lost = useLoad(loadLostCards).data ?? [];
  const size = useScreenSize();
  const members: HomeMember[] = v.members ?? [];
  const { mine, others } = splitTeam(members);
  const hasTabs = members.length > MOST_OPEN_BOARDS;
  const workShape = hasTabs ? "home-work-team" : members.length === 1 ? "home-work-solo" : "";
  const board = (member: HomeMember) => (
    <TodoCard key={member.id} member={member} recaps={recaps} lost={lost} openRecap={v.openRecap} />
  );
  const greeting = <Greeting v={v} />;
  const dates = !can("see_cost") ? null : <DateRangePicker range={range} today={today} change={setRange} />;
  // Before changing what these two boxes show, settle issue #268 first: see HomeStats.tsx.
  const figures = (
    <HomeStatsRow
      range={range}
      today={today}
      impressions={can("see_cost") ? <OutsideImpressions now={outside} /> : null}
      openPerformance={() => v.goTo({ screen: "performance" })}
      openBooks={(tab: string) => v.goTo({ screen: "bookkeeping", books: { tab } })}
    />
  );
  const sabo = <SaboBanner me={String(v.meName ?? "")} tips={own.data ? saboTips(own.data) : []} goTo={v.goTo} />;
  const headlines = (
    <Headlines
      highlights={highlights}
      error={own.error}
      isLoaded={own.data !== null}
      unconnected={can("see_cost") ? notConnected(outside) : null}
    />
  );
  if (size !== "desktop") {
    const parts = { greeting, dates, figures, sabo, headlines };
    return <HomeCompact v={v} size={size} members={members} recaps={recaps} lost={lost} parts={parts} />;
  }
  return (
    <>
      <div style={{ display: "flex", flexWrap: "wrap", flex: "1", alignItems: "stretch" }}>
        <aside
          className="home-side"
          style={{
            flex: "1 1 240px",
            maxWidth: "280px",
            background: "var(--card)",
            borderRight: "1px solid var(--line)",
            padding: "18px 16px",
            boxSizing: "border-box",
          }}
        >
          <ComingUp v={v} />
          <UpNext next={(v.upcoming ?? [])[0]} />
          {v.upcoming?.[0]?.show ? <CalendarShowButtons show={v.upcoming[0].show} viewer={v.me} /> : null}
          <HomeShortcuts />
          <SideDecor side="left" />
        </aside>
        <main
          style={{
            flex: "999 1 520px",
            minWidth: "0",
            padding: "24px",
            boxSizing: "border-box",
            display: "flex",
            flexDirection: "column",
            gap: "18px",
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: "12px",
            }}
          >
            {greeting}
            {dates}
          </div>
          <ShowsToWrapUp v={v} />
          {uses("mileage") && can("see_mileage") ? <ShowsWithoutDrive /> : null}
          {figures}
          {sabo}
          <Problem error={recaps.error} />
          <div className={`home-work ${workShape}`}>
            {uses("todos") ? (
              <div className="todoGrid">
                <NoteFilters filters={v.noteFilters} />
                {hasTabs ? (
                  <>
                    {mine ? board(mine) : null}
                    <TeamTabs members={others}>{board}</TeamTabs>
                  </>
                ) : (
                  members.map(board)
                )}
              </div>
            ) : null}
            <div className="home-work-side">
              {uses("todos") ? <KeepingUp goTo={v.goTo} /> : null}
              {can("see_books") ? <WeekReel goTo={v.goTo} /> : null}
              {uses("todos") ? <TrashCan bump={Number(v.trashBump ?? 0)} /> : null}
            </div>
          </div>
        </main>
        <aside
          className="home-side"
          style={{
            flex: "1 1 260px",
            maxWidth: "320px",
            background: "var(--card)",
            borderLeft: "1px solid var(--line)",
            padding: "18px 16px",
            boxSizing: "border-box",
          }}
        >
          {headlines}
          <div className="home-side-sales" hidden={!can("see_cost")}>
            {can("see_cost") ? <RecentSales today={today} /> : null}
          </div>
          <SideDecor side="right" />
        </aside>
      </div>
    </>
  );
}

function Greeting({ v }: ViewProps) {
  return (
    <div>
      <h1 className="h2" style={{ fontSize: "28px" }}>
        {"Game day, "}
        {v.meName}
      </h1>
      {(v.meBtns ?? []).length ? (
        <div style={{ display: "flex", gap: "6px", alignItems: "center", marginTop: "6px", flexWrap: "wrap" }}>
          <span className="lbl">Signed in as:</span>
          {v.meBtns.map((u: Item, uIndex: number) => (
            <Fragment key={uIndex}>
              <button onClick={u.go} aria-pressed={u.on} style={css(u.style)}>
                {u.name}
              </button>
            </Fragment>
          ))}
        </div>
      ) : null}
    </div>
  );
}

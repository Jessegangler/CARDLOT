// Ported from the clickable mockup ("CARDLOT app: rough UI mockup").
// Home: per-person to-do lists and sticky notes, figures, highlights. This file loads what Home needs and draws the
// desktop; HomeCompact.tsx puts the same parts in another order for phones and tablets (docs/home-layout.md).
// The view only renders; every value and handler comes from the view model (v).

import { uses } from "../../lib/features";
import { Fragment, useState, type ReactNode } from "react";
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
import { ChangeHome } from "./ChangeHome";
import { ComingUp } from "./ComingUp";
import { Headlines } from "./Headlines";
import { kindOf, shownBoxes, STANDARD_LAYOUT } from "./homeBoxes";
import { pickedFigures } from "./homeFigures";
import { HomeCompact } from "./HomeCompact";
import { HomeShortcuts } from "./HomeShortcuts";
import { MOST_OPEN_BOARDS, splitTeam, type HomeMember } from "./homeTeam";
import { KeepingUp } from "./KeepingUp";
import { MyFigures } from "./MyFigures";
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
import { firstStart } from "../../lib/firstStart";
import { GettingSetUp } from "../firstStart/GettingSetUp";
import { can } from "../../lib/whoIsIn";
import { useOutsideNow } from "./useOutsideNow";
import { WeekReel } from "./WeekReel";

export function HomeView({ v }: ViewProps) {
  const today = todayLocal();
  // The dates change Total sales and the picked figures that name them. Listings are always now, and each impressions
  // line names its own dates.
  const [range, setRange] = useState(() => firstRange(today));
  const outside = useOutsideNow();
  const own = useOwnFigures(today);
  const highlights = [...(own.data ? ownHighlights(own.data, today) : []), ...outsideHighlights(outside)];
  const recaps = useRecapNotes();
  const lost = useLoad(loadLostCards).data ?? [];
  const size = useScreenSize();
  const members: HomeMember[] = v.members ?? [];
  const layout = v.homeSettings?.layout ?? STANDARD_LAYOUT;
  const { shows, places } = shownBoxes(layout, kindOf(size), can);
  const myFigures = pickedFigures(layout.figures, can);
  const greeting = <Greeting v={v} />;
  const dates = !can("see_cost") ? null : <DateRangePicker range={range} today={today} change={setRange} />;
  // Before changing what these two boxes show, settle issue #268 first: see HomeStats.tsx.
  const setup = firstStart() === "list" && can("business") ? <GettingSetUp onHome /> : null;
  const figures = (
    <>
      <HomeStatsRow
        range={range}
        today={today}
        impressions={can("see_cost") ? <OutsideImpressions now={outside} /> : null}
        openPerformance={() => v.goTo({ screen: "performance" })}
        openBooks={(tab: string) => v.goTo({ screen: "bookkeeping", books: { tab } })}
      />
      {myFigures.length ? <MyFigures ids={myFigures} range={range} today={today} /> : null}
    </>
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
    const parts = { greeting, setup, dates, figures, sabo, headlines };
    return <HomeCompact {...{ v, size, members, recaps, lost, parts, shows, places }} />;
  }
  const next = v.upcoming?.[0];
  const boxes: Record<string, ReactNode> = {
    calendar: <ComingUp v={v} />,
    next: next ? (
      <>
        <UpNext next={next} />
        {next.show ? <CalendarShowButtons show={next.show} viewer={v.me} /> : null}
      </>
    ) : null,
    shortcuts: <HomeShortcuts />,
    sabo,
    keeping_up: <KeepingUp goTo={v.goTo} />,
    week: <WeekReel goTo={v.goTo} />,
    news: headlines,
    sales: <RecentSales today={today} />,
  };
  const [left, middle, beside, right] = places;
  const work = (
    <HomeWork
      key="boards"
      v={v}
      members={members}
      shows={{ todos: shows("todos"), notes: shows("notes") }}
      beside={beside.map((id) => (
        <Fragment key={id}>{boxes[id]}</Fragment>
      ))}
      board={(member) => (
        <TodoCard
          key={member.id}
          {...{ member, recaps, lost }}
          shows={{ todos: shows("todos"), notes: shows("notes") }}
          openRecap={v.openRecap}
        />
      )}
    />
  );
  return (
    <>
      <div style={{ display: "flex", flexWrap: "wrap", flex: "1", alignItems: "stretch" }}>
        <SideColumn side="left" ids={left.filter((id) => boxes[id])} boxes={boxes} hasPictures={shows("pictures")} />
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
            <div>
              {greeting}
              <ChangeHome home={v.homeSettings ?? null} changed={v.changeHomeSettings} />
            </div>
            {dates}
          </div>
          <ShowsToWrapUp v={v} />
          {uses("mileage") && can("see_mileage") ? <ShowsWithoutDrive /> : null}
          {setup}
          {figures}
          <Problem error={recaps.error} />
          {/* The boxes beside the boards stay when the boards are off. */}
          {(middle.includes("boards") ? middle : [...middle, "boards"]).map((id) =>
            id === "boards" ? work : <Fragment key={id}>{boxes[id]}</Fragment>,
          )}
        </main>
        <SideColumn side="right" ids={right} boxes={boxes} hasPictures={shows("pictures")} />
      </div>
    </>
  );
}

interface SideColumnProps {
  side: "left" | "right";
  ids: string[];
  boxes: Record<string, ReactNode>;
  hasPictures: boolean;
}

const SIDE_WIDTHS = { left: { flex: "1 1 240px", maxWidth: "280px" }, right: { flex: "1 1 260px", maxWidth: "320px" } };

/** Left out when nothing is in it, so the middle gets the room. */
function SideColumn({ side, ids, boxes, hasPictures }: SideColumnProps) {
  if (!ids.length && !hasPictures) return null;
  return (
    <aside
      className="home-side"
      style={{
        ...SIDE_WIDTHS[side],
        background: "var(--card)",
        [side === "left" ? "borderRight" : "borderLeft"]: "1px solid var(--line)",
        padding: "18px 16px",
        boxSizing: "border-box",
      }}
    >
      {ids.map((id) => (
        <div key={id} className={`home-side-box home-side-${id}`}>
          {boxes[id]}
        </div>
      ))}
      {hasPictures ? <SideDecor side={side} /> : null}
    </aside>
  );
}

interface HomeWorkProps extends ViewProps {
  members: HomeMember[];
  shows: { todos: boolean; notes: boolean };
  beside: ReactNode[];
  board: (member: HomeMember) => ReactNode;
}

/** The boards, and the boxes beside them. When there is only one of the two, it gets the whole width. */
function HomeWork({ v, members, shows, beside, board }: HomeWorkProps) {
  const { mine, others } = splitTeam(members);
  const hasTabs = members.length > MOST_OPEN_BOARDS;
  const hasBoards = shows.todos || shows.notes;
  if (!hasBoards && !beside.length) return null;
  const isInOneColumn = members.length === 1 || !hasBoards || !beside.length;
  const shape = isInOneColumn ? "home-work-solo" : hasTabs ? "home-work-team" : "";
  return (
    <div className={`home-work ${shape}`}>
      {hasBoards ? (
        <div className="todoGrid">
          {shows.notes ? <NoteFilters filters={v.noteFilters} /> : null}
          {hasTabs ? (
            <>
              {mine ? board(mine) : null}
              <TeamTabs members={others} shows={shows}>
                {board}
              </TeamTabs>
            </>
          ) : (
            members.map(board)
          )}
        </div>
      ) : null}
      {beside.length || shows.notes ? (
        <div className="home-work-side">
          {beside}
          {shows.notes ? <TrashCan bump={Number(v.trashBump ?? 0)} /> : null}
        </div>
      ) : null}
    </div>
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

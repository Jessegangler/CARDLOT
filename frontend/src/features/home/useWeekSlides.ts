// What the team did in the last seven days, for "This week" on Home (WeekReel.tsx on a desktop, WeekList.tsx on a phone):
// every step in the server's audit log, repeats by one person within the hour as one.

import { useLoad } from "../bookkeeping/useLoad";
import { loadHistory } from "../operations/history/historyApi";
import { groupEvents, timeLabel, type HistoryEvent } from "../operations/history/historyLogic";
import { loadWeekReel } from "../operations/track/trackApi";
import { addDays, todayLocal } from "../performance/dateRange";

/** Signing in and app settings are in History, but they are not steps in the business. */
const LEFT_OUT = "System";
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

export type WeekSlide = ReturnType<typeof slidesOf>[number];

/** "Thu 9:50 PM" */
export const whenOf = (slide: WeekSlide) => `${weekday(slide.ts)} ${timeLabel(slide.ts)}`;

/** The step as the rest of a sentence that starts with who did it. */
export const whatOf = ({ text }: WeekSlide) =>
  /^[A-Z][a-z]/.test(text) ? text[0].toLowerCase() + text.slice(1) : text;

/** The steps, newest first, and what to say when there are none. */
export function useWeekSlides(): { slides: WeekSlide[]; emptyText: string } {
  const today = todayLocal();
  const setting = useLoad(() => loadWeekReel().catch(() => ({ areas: [], days: DAYS, choices: [] })));
  const days = setting.data?.days ?? DAYS;
  const week = useLoad(() => loadHistory({ from: addDays(today, 1 - days) }, EVENTS_READ), `${today} ${days}`);
  const emptyText =
    week.error ||
    (week.loading
      ? "Loading…"
      : `Nothing has been done in CARDLOT in the last ${days === DAYS ? "seven" : days} days.`);
  return { slides: slidesOf(week.data?.events ?? [], setting.data?.areas ?? []), emptyText };
}

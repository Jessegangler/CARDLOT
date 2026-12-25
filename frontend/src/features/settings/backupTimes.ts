import { serverTime } from "../../lib/serverTime";

/** A backup's time as people read it: "Thu, Dec 24, 2026, 2:41 PM". */
export const when = (stamp: string) =>
  serverTime(stamp).toLocaleString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

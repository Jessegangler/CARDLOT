// Under the rolling calendar: a badge for what's on today, or what's coming up next (a Whatnot stream, a card
// show, a deadline...). Comes from the same upcoming list as the calendar box.
// BACKEND (calendar): the calendar is still the mockup's; GET /api/calendar/events will feed both.

import type { Item } from "../../app/types";
import "./home.css";
import { badgeFor } from "./upNextBadges";

export function UpNext({ next }: { next: Item | undefined }) {
  if (!next) return null;
  const badge = badgeFor(String(next.type));
  return (
    <button className={`upnext ${badge.className}`} onClick={next.open}>
      <span className="upnext-emblem" aria-hidden="true">
        <span className="upnext-icon">{badge.icon}</span>
        <span className="upnext-tag">{badge.tag}</span>
      </span>
      <span className="upnext-text">
        <span className="upnext-when">
          {next.dayLabel === "Today" ? "Today" : `Up next · ${next.dayLabel}`}
          {next.time && next.time !== "All day" ? ` · ${next.time}` : ""}
        </span>
        <span className="upnext-title">{next.title}</span>
      </span>
    </button>
  );
}

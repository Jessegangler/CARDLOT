/** "Up next" under the rolling calendar: a badge for the next event, by its type. Pure data. */

export interface UpNextBadge {
  icon: string;
  /** Short word on the badge, e.g. "LIVE" for a Whatnot stream. */
  tag: string;
  className: string;
}

/** Keyed by the calendar's type label ("Card show", "Whatnot stream", ...). Anything else gets the plain badge. */
const BADGES: Record<string, UpNextBadge> = {
  "Whatnot stream": { icon: "🎥", tag: "LIVE", className: "upnext-stream" },
  "Card show": { icon: "🃏", tag: "SHOW", className: "upnext-show" },
  Deadline: { icon: "⏰", tag: "DUE", className: "upnext-deadline" },
  "Tax / filing": { icon: "🧾", tag: "TAX", className: "upnext-tax" },
  Renewal: { icon: "🔁", tag: "RENEW", className: "upnext-renew" },
  Meeting: { icon: "🤝", tag: "MEET", className: "upnext-meet" },
};

export function badgeFor(type: string): UpNextBadge {
  return BADGES[type] ?? { icon: "📅", tag: "NEXT", className: "upnext-plain" };
}

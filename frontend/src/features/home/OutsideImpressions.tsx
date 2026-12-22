// Home, under Current listings: how often our things were seen on eBay, Whatnot and YouTube.

import { IMPRESSION_LINES, impressionText, type OutsideNow } from "./outsideNews";

export function OutsideImpressions({ now }: { now: OutsideNow }) {
  return (
    <div style={{ fontSize: "14px", marginTop: "6px", lineHeight: "1.7" }}>
      {IMPRESSION_LINES.map((line) => (
        <div key={line.source}>
          {line.name} {impressionText(line, now[line.source])}
        </div>
      ))}
    </div>
  );
}

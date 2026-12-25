// Home, under Current listings: how often our things were seen on eBay, Whatnot and YouTube. The dates chosen on Home
// don't apply: each line says which ones it covers.

import { usesChannel } from "../../lib/features";
import { NotConnected } from "../../lib/NotConnected";
import { IMPRESSION_LINES, impressionText, notConnected, type OutsideNow } from "./outsideNews";

export function OutsideImpressions({ now }: { now: OutsideNow }) {
  const missing = notConnected(now);
  const lines = IMPRESSION_LINES.filter(
    (line) => usesChannel(line.source) && now[line.source]?.state !== "not_connected",
  );
  // eBay's line stands apart, marked "From eBay": eBay's agreement forbids setting it next to other services (#275).
  const ebay = lines.filter((line) => line.source === "ebay");
  const others = lines.filter((line) => line.source !== "ebay");
  return (
    <div style={{ fontSize: "14px", marginTop: "6px", lineHeight: "1.7" }}>
      {ebay.map((line) => (
        <div key={line.source} aria-label="From eBay" style={{ marginBottom: "8px" }}>
          <div className="lbl">From eBay</div>
          Impressions {impressionText(line, now[line.source])}
        </div>
      ))}
      {others.map((line) => (
        <div key={line.source}>
          {line.name} {impressionText(line, now[line.source])}
        </div>
      ))}
      {missing ? (
        <NotConnected
          kind="connect"
          what={`How often people saw our things on ${missing.names} will show here.`}
          needs={missing.needs}
        />
      ) : null}
    </div>
  );
}

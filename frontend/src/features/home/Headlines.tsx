// Recent highlights and headlines: news from our own sales, lots and listings, then from the connected channels.

import { Fragment } from "react";
import { NotConnected } from "../../lib/NotConnected";
import type { Highlight, notConnected } from "./outsideNews";

interface HeadlinesProps {
  highlights: Highlight[];
  error: string;
  isLoaded: boolean;
  /** The channels whose news is still to be connected, if any. */
  unconnected: ReturnType<typeof notConnected>;
}

export function Headlines({ highlights, error, isLoaded, unconnected }: HeadlinesProps) {
  return (
    <>
      <div className="h2" style={{ fontSize: "18px" }}>
        Recent highlights and headlines
      </div>
      <div style={{ fontSize: "13px", color: "var(--muted)", margin: "4px 0 10px" }}>
        From our own sales, lots and listings
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
        {highlights.map((h, hIndex) => (
          <Fragment key={hIndex}>
            <div className="home-highlight">
              <div style={{ fontSize: "14px", lineHeight: "1.4" }}>{h.text}</div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ fontSize: "12px", color: "var(--muted)" }}>{h.date}</span>
                {h.up ? (
                  <>
                    <svg
                      width="22"
                      height="22"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="#16a34a"
                      strokeWidth="3"
                      role="img"
                      aria-label="Good news"
                    >
                      <path d="M12 19V5M5 12l7-7 7 7"></path>
                    </svg>
                  </>
                ) : null}
                {h.down ? (
                  <>
                    <svg
                      width="22"
                      height="22"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="#dc2626"
                      strokeWidth="3"
                      role="img"
                      aria-label="Slipping"
                    >
                      <path d="M12 5v14M5 12l7 7 7-7"></path>
                    </svg>
                  </>
                ) : null}
              </div>
            </div>
          </Fragment>
        ))}
        {error ? <div className="home-stat-note">{error}</div> : null}
        {isLoaded && highlights.length === 0 ? <div className="home-stat-note">Nothing to report yet.</div> : null}
        {unconnected ? (
          <NotConnected
            kind="connect"
            what={`News from ${unconnected.names} will show here.`}
            needs={unconnected.needs}
          />
        ) : null}
      </div>
    </>
  );
}

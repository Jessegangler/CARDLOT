// Ported from the clickable mockup ("CARDLOT app: rough UI mockup").
// Notifications: inbox by type and the History (audit log).
// The view only renders; every value and handler comes from the view model (v).

import { Fragment } from "react";
import type { Item, ViewProps } from "../../app/types";
import { HistoryTab } from "./HistoryTab";
import { InboxTab } from "./InboxTab";

export function NotificationsView({ v }: ViewProps) {
  return (
    <>
      <main
        style={{
          padding: "24px",
          maxWidth: "980px",
          width: "100%",
          boxSizing: "border-box",
          margin: "0 auto",
          display: "flex",
          flexDirection: "column",
          gap: "16px",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-end",
            flexWrap: "wrap",
            gap: "10px",
          }}
        >
          <div>
            <div
              style={{
                color: "var(--accent)",
                font: "700 12px Inter",
                letterSpacing: ".14em",
                textTransform: "uppercase",
              }}
            >
              {v.meName}'s inbox
            </div>
            <h1 className="h2" style={{ fontSize: "40px", fontStyle: "italic" }}>
              All notifications
            </h1>
          </div>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            {(v.nTabs ?? []).map((t: Item, tIndex: number) => (
              <Fragment key={tIndex}>
                <button className={t.cls} onClick={t.go}>
                  {t.l}
                </button>
              </Fragment>
            ))}
            <button className="btn2" onClick={() => v.openSettings("notifications")}>
              Notification settings
            </button>
          </div>
        </div>
        {v.tabInbox ? <InboxTab v={v} /> : null}
        {v.tabHistory ? <HistoryTab v={v} /> : null}
      </main>
    </>
  );
}

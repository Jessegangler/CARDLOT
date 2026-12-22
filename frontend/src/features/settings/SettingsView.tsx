// Settings (the gear in the top bar): the tab strip, and one file per page (NotificationsTab, AccountTab, UsersTab;
// Backups is still here until #138). Each page's BACKEND note says which call will save it.

import { useState } from "react";
import type { ViewProps } from "../../app/types";
import { AccountTab } from "./AccountTab";
import { NotificationsTab } from "./NotificationsTab";
import "./settings.css";
import { UsersTab } from "./UsersTab";

export const SETTINGS_TABS = [
  ["notifications", "Notification settings"],
  ["account", "Account and password"],
  ["users", "Users and roles"],
  ["backups", "Backups"],
] as const;
export type SettingsTab = (typeof SETTINGS_TABS)[number][0];

const BACKUPS = [
  { when: "Sun, Dec 20, 3:00 AM", size: "18.4 MB", kind: "Weekly" },
  { when: "Sun, Dec 13, 3:00 AM", size: "18.1 MB", kind: "Weekly" },
  { when: "Sun, Dec 6, 3:00 AM", size: "17.6 MB", kind: "Weekly" },
  { when: "Tue, Dec 1, 8:00 AM", size: "17.5 MB", kind: "Month end (November)" },
];

export function SettingsView({ v }: ViewProps) {
  const tab = (v.settingsTab ?? "notifications") as SettingsTab;
  const say = v.saySettings as (text: string) => void;
  const [schedule, setSchedule] = useState("weekly");
  const isApprover = String(v.role ?? "") === "approver";

  return (
    <main className="set-page">
      <div>
        <h1 className="h2">Settings</h1>
        <div className="set-sub">Your name saves. Notification settings and roles are not saved yet (#146).</div>
      </div>
      <div className="set-tabs" role="tablist">
        {SETTINGS_TABS.map(([key, label]) => (
          <button
            key={key}
            role="tab"
            aria-selected={tab === key}
            className={tab === key ? "acctTab acctTabOn" : "acctTab"}
            onClick={() => v.openSettings(key)}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "notifications" ? <NotificationsTab say={say} /> : null}
      {tab === "account" ? (
        <AccountTab me={String(v.me ?? "")} say={say} renamed={v.setMeName} />
      ) : null}
      {tab === "users" ? <UsersTab isApprover={isApprover} /> : null}

      {tab === "backups" ? (
        // BACKEND (backups): GET /api/backups; POST /api/backups (now); GET /api/backups/:id/download;
        // the schedule is a setting.
        <section className="card set-card">
          <div className="set-row">
            <div>
              <b>Automatic backups</b>
              <div className="set-about">
                Not running yet. The list below is a sample. Today a copy is saved only before the inventory is cleared.
              </div>
            </div>
            <select className="in set-select" value={schedule} onChange={(e) => setSchedule(e.target.value)}>
              <option value="daily">Every night</option>
              <option value="weekly">Every Sunday</option>
            </select>
          </div>
          <table className="set-table">
            <thead>
              <tr>
                <th>Backup</th>
                <th>Kind</th>
                <th>Size</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {BACKUPS.map((backup) => (
                <tr key={backup.when}>
                  <td>{backup.when}</td>
                  <td>{backup.kind}</td>
                  <td>{backup.size}</td>
                  <td>
                    <button className="btn2" onClick={() => say("Downloads come with the server (mock-up).")}>
                      Download
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div>
            <button className="btn" onClick={() => say("Not built yet: nothing was backed up.")}>
              Back up now
            </button>
          </div>
        </section>
      ) : null}
    </main>
  );
}

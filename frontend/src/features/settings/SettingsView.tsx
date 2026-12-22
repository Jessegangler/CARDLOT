// Settings (the gear in the top bar): notification settings, account and password, users and roles, and backups.
// The parts that wait for the server say so. Backups are built in #138.

import { useState } from "react";
import type { ViewProps } from "../../app/types";
import { NotConnected } from "../../lib/NotConnected";
import "./settings.css";

export const SETTINGS_TABS = [
  ["notifications", "Notification settings"],
  ["account", "Account and password"],
  ["users", "Users and roles"],
  ["backups", "Backups"],
] as const;
export type SettingsTab = (typeof SETTINGS_TABS)[number][0];

const ROLES: Record<string, string> = {
  approver: "Approver: can post, approve, reverse and lock in the books, and change roles",
  partner: "Partner: can enter everything as a draft; the approver posts it",
};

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

  return (
    <main className="set-page">
      <div>
        <h1 className="h2">Settings</h1>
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

      {tab === "notifications" ? (
        // BACKEND (notification settings): GET/PUT /api/users/me/notification-settings
        // {kinds: {kind: [app, email, phone]}, quiet_hours, digest}.
        <section className="card set-card">
          <NotConnected
            what="What you are told about, where (in the app, by email or on your phone) and quiet hours will be set here."
            connection="our own database, plus an email service and phone push"
          />
        </section>
      ) : null}

      {tab === "account" ? (
        // BACKEND (account): PATCH /api/users/me {display_name, email}; POST /api/auth/change-password (Jesse's side).
        <section className="card set-card">
          <div className="set-row">
            <div>
              <b>Signed in as {String(v.me ?? "")}</b>
              <div className="set-about">{ROLES[String(v.role ?? "")]}</div>
            </div>
          </div>
          <NotConnected
            what="Your name in the app and your email address will be changed here."
            connection="our own database"
          />
          <div className="set-row">
            <div>
              <b>Password</b>
              <div className="set-about">Sign-in is switched off while we test. Passwords come back with it.</div>
            </div>
            <button className="btn2" disabled>
              Change password
            </button>
          </div>
          <div className="set-row">
            <div>
              <b>Theme</b>
              <div className="set-about">Pick it from the gear menu: Light, Lights out, Dim or Night game.</div>
            </div>
          </div>
        </section>
      ) : null}

      {tab === "users" ? (
        // BACKEND (users and roles): GET /api/users; PATCH /api/users/:id {role}, approver only (the server checks).
        <section className="card set-card">
          <NotConnected
            what="Each partner's sign-in and role will be listed and changed here."
            connection="our own database"
          />
          <ul className="set-roles">
            {Object.entries(ROLES).map(([key, text]) => (
              <li key={key}>{text}</li>
            ))}
          </ul>
        </section>
      ) : null}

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

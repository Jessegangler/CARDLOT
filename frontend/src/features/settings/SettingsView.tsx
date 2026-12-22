// Settings (the gear in the top bar): notification settings, account and password, users and roles, and backups.
// A mock-up for now: nothing here is saved yet. Each tab's BACKEND note says which call will save it.

import { useState } from "react";
import type { ViewProps } from "../../app/types";
import "./settings.css";

export const SETTINGS_TABS = [
  ["notifications", "Notification settings"],
  ["account", "Account and password"],
  ["users", "Users and roles"],
  ["backups", "Backups"],
] as const;
export type SettingsTab = (typeof SETTINGS_TABS)[number][0];

const CHANNELS = ["In the app", "Email", "Phone"] as const;
const KINDS: { kind: string; about: string; on: boolean[] }[] = [
  { kind: "Sales", about: "A card sells on eBay, Whatnot or at a show", on: [true, false, true] },
  { kind: "Purchases", about: "A partner buys cards or a collection", on: [true, false, false] },
  { kind: "Shipping", about: "Orders waiting to ship, labels bought", on: [true, false, true] },
  { kind: "Bookkeeping", about: "Payouts to book, matches to approve, month-end", on: [true, true, false] },
  { kind: "To-dos and sticky notes", about: "A note left for you, a to-do going overdue", on: [true, false, true] },
  { kind: "Sabo price alerts", about: "A card you hold is selling 30% over what we paid", on: [true, false, false] },
  { kind: "Calendar reminders", about: "Card shows, Whatnot streams, renewals", on: [true, true, true] },
  { kind: "Goals and highlights", about: "A goal hit, a number slipping", on: [true, false, false] },
];

const PARTNERS = [
  { name: "Jesse", role: "approver", job: "Business administrator: bookkeeping, legal, editing" },
  { name: "Lucas", role: "partner", job: "Inventory, buying, social media, Whatnot streamer" },
  { name: "Jaren", role: "partner", job: "Shipping and receiving, the eBay store" },
];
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

function Toggle({ on, label, flip }: { on: boolean; label: string; flip: () => void }) {
  return (
    <button
      className={on ? "set-toggle on" : "set-toggle"}
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={flip}
    >
      <span />
    </button>
  );
}

export function SettingsView({ v }: ViewProps) {
  const tab = (v.settingsTab ?? "notifications") as SettingsTab;
  const say = v.saySettings as (text: string) => void;
  const [kinds, setKinds] = useState(KINDS);
  const [quiet, setQuiet] = useState(true);
  const [digest, setDigest] = useState("daily");
  const [roles, setRoles] = useState(PARTNERS.map((partner) => partner.role));
  const [schedule, setSchedule] = useState("weekly");
  const isApprover = String(v.role ?? "") === "approver";
  const flip = (row: number, channel: number) =>
    setKinds(kinds.map((k, i) => (i === row ? { ...k, on: k.on.map((on, c) => (c === channel ? !on : on)) } : k)));

  return (
    <main className="set-page">
      <div>
        <h1 className="h2">Settings</h1>
        <div className="set-sub">Mock-up: changes here are not saved yet.</div>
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
          <table className="set-table">
            <thead>
              <tr>
                <th>Tell me about</th>
                {CHANNELS.map((channel) => (
                  <th key={channel}>{channel}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {kinds.map((row, r) => (
                <tr key={row.kind}>
                  <td>
                    <b>{row.kind}</b>
                    <div className="set-about">{row.about}</div>
                  </td>
                  {CHANNELS.map((channel, c) => (
                    <td key={channel}>
                      <Toggle on={row.on[c]} label={`${row.kind} by ${channel}`} flip={() => flip(r, c)} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <div className="set-row">
            <div>
              <b>Quiet hours</b>
              <div className="set-about">No phone alerts from 10 PM to 7 AM. They wait in the app.</div>
            </div>
            <Toggle on={quiet} label="Quiet hours" flip={() => setQuiet(!quiet)} />
          </div>
          <div className="set-row">
            <div>
              <b>Email summary</b>
              <div className="set-about">One email with everything you missed.</div>
            </div>
            <select className="in set-select" value={digest} onChange={(e) => setDigest(e.target.value)}>
              <option value="off">Off</option>
              <option value="daily">Every morning</option>
              <option value="weekly">Every Monday</option>
            </select>
          </div>
          <div>
            <button className="btn" onClick={() => say("Notification settings saved (mock-up).")}>
              Save
            </button>
          </div>
        </section>
      ) : null}

      {tab === "account" ? (
        // BACKEND (account): PATCH /api/users/me {display_name, email}; POST /api/auth/change-password (Jesse's side).
        <section className="card set-card">
          <div className="set-fields">
            <label>
              <span className="lbl">Name shown in the app</span>
              <input className="in" defaultValue={String(v.me ?? "")} />
            </label>
            <label>
              <span className="lbl">Email for summaries</span>
              <input className="in" type="email" placeholder="you@example.com" />
            </label>
          </div>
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
          <div>
            <button className="btn" onClick={() => say("Account saved (mock-up).")}>
              Save
            </button>
          </div>
        </section>
      ) : null}

      {tab === "users" ? (
        // BACKEND (users and roles): GET /api/users; PATCH /api/users/:id {role}, approver only (the server checks).
        <section className="card set-card">
          {PARTNERS.map((partner, i) => (
            <div key={partner.name} className="set-row">
              <div className="set-user">
                <span className="set-avatar">{partner.name[0]}</span>
                <div>
                  <b>{partner.name}</b>
                  <div className="set-about">{partner.job}</div>
                </div>
              </div>
              <select
                className="in set-select"
                value={roles[i]}
                disabled={!isApprover}
                aria-label={`${partner.name}'s role`}
                onChange={(e) => setRoles(roles.map((role, r) => (r === i ? e.target.value : role)))}
              >
                <option value="approver">Approver</option>
                <option value="partner">Partner</option>
              </select>
            </div>
          ))}
          <ul className="set-roles">
            {Object.entries(ROLES).map(([key, text]) => (
              <li key={key}>{text}</li>
            ))}
          </ul>
          {!isApprover ? <div className="set-about">Only the approver can change roles.</div> : null}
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

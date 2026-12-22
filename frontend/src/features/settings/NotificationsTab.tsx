// Settings › Notification settings: which notices each partner gets, and where. Mock-up until #146 saves it.

import { useState } from "react";
import { Toggle } from "./Toggle";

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

export function NotificationsTab({ say }: { say: (text: string) => void }) {
  const [kinds, setKinds] = useState(KINDS);
  const [quiet, setQuiet] = useState(true);
  const [digest, setDigest] = useState("daily");
  const flip = (row: number, channel: number) =>
    setKinds(kinds.map((k, i) => (i === row ? { ...k, on: k.on.map((on, c) => (c === channel ? !on : on)) } : k)));
  return (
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
  );
}

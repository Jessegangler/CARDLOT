/** The reminders in the Add event form (#150): how long before, and for everyone or one partner. They ring in the bell. */

import { useLoad } from "../bookkeeping/useLoad";
import { loadUsers } from "../settings/usersApi";
import type { Reminder } from "./events";

const BEFORE: [number, string][] = [
  [0, "When it starts"],
  [15, "15 minutes before"],
  [60, "1 hour before"],
  [180, "3 hours before"],
  [1440, "1 day before"],
  [2880, "2 days before"],
  [10080, "1 week before"],
];
const NEW: Reminder = { username: "", minutes_before: 60 };
const MOST = 10; // as many as the server takes

interface Props {
  reminders: Reminder[];
  onChange: (reminders: Reminder[]) => void;
}

export function ReminderFields({ reminders, onChange }: Props) {
  const users = useLoad(loadUsers);
  const change = (index: number, part: Partial<Reminder>) =>
    onChange(reminders.map((each, at) => (at === index ? { ...each, ...part } : each)));
  return (
    <div>
      <span className="lbl">Reminders in the bell</span>
      {reminders.map((reminder, index) => (
        <div key={index} className="calendar-reminder">
          <select
            className="in"
            aria-label={`Reminder ${index + 1}: when`}
            value={reminder.minutes_before}
            onChange={(e) => change(index, { minutes_before: Number(e.target.value) })}
          >
            {BEFORE.some(([minutes]) => minutes === reminder.minutes_before) ? null : (
              <option value={reminder.minutes_before}>{reminder.minutes_before} minutes before</option>
            )}
            {BEFORE.map(([minutes, words]) => (
              <option key={minutes} value={minutes}>
                {words}
              </option>
            ))}
          </select>
          <select
            className="in"
            aria-label={`Reminder ${index + 1}: for whom`}
            value={reminder.username}
            onChange={(e) => change(index, { username: e.target.value })}
          >
            <option value="">Everyone</option>
            {/* Kept while the list of partners loads, or when that partner is gone. */}
            {reminder.username && !users.data?.some((user) => user.username === reminder.username) ? (
              <option value={reminder.username}>{reminder.username}</option>
            ) : null}
            {users.data?.map((user) => (
              <option key={user.username} value={user.username}>
                {user.display_name || user.username}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn2"
            aria-label={`Remove reminder ${index + 1}`}
            onClick={() => onChange(reminders.filter((_, at) => at !== index))}
          >
            ✕
          </button>
        </div>
      ))}
      {reminders.length < MOST ? (
        <button type="button" className="btn2" onClick={() => onChange([...reminders, NEW])}>
          + Add a reminder
        </button>
      ) : null}
    </div>
  );
}

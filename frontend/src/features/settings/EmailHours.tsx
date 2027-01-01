// Settings › Notification settings: the daily summary by email, and the hours without emails (#364).

import type { EmailTimes } from "./alertEmailsApi";
import { Toggle } from "./Toggle";

const HOURS = Array.from({ length: 24 }, (_, hour) => hour);
const shown = (hour: number) => `${hour % 12 || 12} ${hour < 12 ? "AM" : "PM"}`;

interface EmailHoursProps {
  times: EmailTimes;
  busy: boolean;
  change: (times: EmailTimes) => void;
}

export function EmailHours({ times, busy, change }: EmailHoursProps) {
  const hour = (label: string, field: "quiet_from" | "quiet_to" | "summary_at") => (
    <label>
      <span className="lbl">{label}</span>
      <select
        className="in"
        value={times[field]}
        disabled={busy || (field === "summary_at" && !times.summary)}
        onChange={(e) => change({ ...times, [field]: Number(e.target.value) })}
      >
        {HOURS.map((each) => (
          <option key={each} value={each}>
            {shown(each)}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <>
      <div className="set-row">
        <div>
          <b>Daily summary by email</b>
          <div className="set-about">How much is new under your bell. No email on a day without news.</div>
        </div>
        <Toggle
          on={times.summary}
          label="Daily summary by email"
          flip={() => change({ ...times, summary: !times.summary })}
          disabled={busy}
        />
      </div>
      <div className="set-fields">
        {hour("Summary at", "summary_at")}
        {hour("Quiet from", "quiet_from")}
        {hour("Quiet until", "quiet_to")}
      </div>
      <div className="set-about">
        {times.quiet_from === times.quiet_to
          ? "No quiet hours: urgent emails come at any time."
          : "Urgent emails wait until the quiet hours are over. Only a card that sold twice comes through."}
      </div>
    </>
  );
}

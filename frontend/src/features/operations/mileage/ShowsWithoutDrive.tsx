// The reminder on Home and in the Mileage log (#237): a line for each finished card show without a drive. It opens the same
// card as the show's page, and stays for everyone until the drive is logged or there was no trip.

import { useState } from "react";
import { can } from "../../../lib/whoIsIn";
import { useLoad } from "../../bookkeeping/useLoad";
import "../../events/events.css";
import { dayLabel } from "../../performance/dateRange";
import { LogTheDrive } from "./LogTheDrive";
import { loadShowsWithoutDrive, type ShowWithoutDrive } from "./mileageApi";

interface ShowsWithoutDriveProps {
  /** Looks again when this changes: a drive logged by hand counts too. */
  version?: string;
  changed?: () => void;
}

export function ShowsWithoutDrive({ version, changed }: ShowsWithoutDriveProps) {
  const shows = useLoad(loadShowsWithoutDrive, version);
  /** Kept on screen after it is logged, so what was saved shows and "No trip to log" can be undone. */
  const [opened, setOpened] = useState<ShowWithoutDrive | null>(null);
  const update = () => {
    shows.reload();
    changed?.();
  };
  return (
    <>
      {(shows.data ?? [])
        .filter((show) => show.id !== opened?.id)
        .map((show) => (
          <div key={show.id} role="status" className="events-wrap-up">
            <span>
              {can("log_own") ? "Log the drive to" : "No drive is logged yet to"} <b>{show.name}</b> (
              {dayLabel(show.show_date, true)}).
            </span>
            <button className="btn" hidden={!can("log_own")} onClick={() => setOpened(show)}>
              Log the drive
            </button>
          </div>
        ))}
      {opened ? <LogTheDrive key={opened.id} show={opened} changed={update} /> : null}
    </>
  );
}

// The Team box (#484): off until a sport is picked, then it offers that sport's teams and filters them as you type.
// A name that is on no list is kept as typed: old and local teams are real.

import { useId } from "react";
import { useLoad } from "../../bookkeeping/useLoad";
import { loadTeams, wrongSport } from "./teams";

interface Props {
  sport: string;
  value: string;
  onChange: (team: string) => void;
  ariaLabel?: string;
  maxLength?: number;
  /** The sport was just changed: ask for the team to be looked at. */
  review?: boolean;
  /** Offers to keep the team as it is after such a change. */
  onKeep?: () => void;
  /** Said in place of "Choose a sport first." */
  noSport?: string;
}

export function TeamBox({ sport, value, onChange, ariaLabel, maxLength, review, onKeep, noSport }: Props) {
  const list = useId();
  const { data } = useLoad(loadTeams);
  const teams = data?.[sport] ?? [];
  const typed = value.trim().toLowerCase();
  const misfit = wrongSport(data, sport, value);
  const unlisted =
    typed && teams.length > 0 && !teams.some((each) => each.team.toLowerCase().includes(typed)) && !misfit;
  let note = "";
  if (!sport) note = noSport ?? "Choose a sport first.";
  else if (misfit) note = `That isn't a ${sport} team. Pick another or clear it.`;
  else if (unlisted) note = `No ${sport} team by that name. It will be saved as typed.`;
  else if (review) note = value ? "The sport changed. Check the team." : "Pick the team, or leave it blank.";
  return (
    <>
      <input
        className="in"
        list={list}
        value={value}
        disabled={!sport}
        aria-label={ariaLabel}
        maxLength={maxLength}
        onChange={(event) => onChange(event.target.value)}
      />
      <datalist id={list}>
        {teams.map(({ team }) => (
          <option key={team} value={team} />
        ))}
      </datalist>
      {note ? <span className={misfit ? "purchase-error" : "perf-note"}>{note}</span> : null}{" "}
      {value && sport && !misfit && review && onKeep ? (
        <button type="button" className="acctLink" onClick={onKeep}>
          Keep this team
        </button>
      ) : null}
      {value && (!sport || misfit) ? (
        <button type="button" className="acctLink" onClick={() => onChange("")}>
          Clear team
        </button>
      ) : null}
    </>
  );
}

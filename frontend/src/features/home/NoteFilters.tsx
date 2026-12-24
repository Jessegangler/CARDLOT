// Which sticky notes every board shows, by subject (#515). Nothing in a shop with no subjects.

import type { Item } from "../../app/types";
import "./home.css";

export function NoteFilters({ filters }: { filters?: Item[] }) {
  if (!filters?.length) return null;
  return (
    <div className="noteFilters" role="group" aria-label="Show sticky notes">
      <span>Sticky notes:</span>
      {filters.map((filter) => (
        <button key={filter.name} className="noteButton" aria-pressed={filter.on} onClick={filter.pick}>
          {filter.name}
        </button>
      ))}
    </div>
  );
}

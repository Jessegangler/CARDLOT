// The metal trash can in the bottom-right corner of the home page. Drag a sticky note onto it when it's done.
// The lid opens while a note is over it (the drag code in viewModel.js toggles "open") and bounces after a throw.
// BACKEND (sticky notes): DELETE /api/notes/:id when a note is thrown away (see the to-do + sticky notes note).

import "./home.css";

export function TrashCan({ bump }: { bump: number }) {
  return (
    <div className="trash-can" data-trash title="Drag a sticky note here when it's done">
      <div key={bump} className={bump > 0 ? "trash-can-inner bump" : "trash-can-inner"}>
        <div className="trash-lid">
          <span className="trash-handle" />
        </div>
        <div className="trash-body" />
      </div>
      <span className="trash-label">Done? Toss it</span>
    </div>
  );
}

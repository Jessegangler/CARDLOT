import { useRef } from "react";
import "./home.css";
import { useFocusIfLost } from "./useFocusIfLost";

/** For a few seconds after a note was thrown away: the way back. */
export function ThrownNote({ bringBack }: { bringBack: () => void }) {
  const undo = useRef<HTMLButtonElement>(null);
  useFocusIfLost(undo);
  return (
    <div className="note-thrown" role="status">
      <span>Note thrown away.</span>
      <button ref={undo} onClick={bringBack}>
        Undo
      </button>
    </div>
  );
}

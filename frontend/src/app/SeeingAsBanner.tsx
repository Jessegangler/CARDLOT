import { useAction } from "../features/bookkeeping/useLoad";
import { openAgain, stopSeeingAs } from "./session";
import "./seeingAsBanner.css";

/** On every page while someone looks at CARDLOT as another person (#583). The server refuses to save anything then. */
export function SeeingAsBanner({ name, role }: { name: string; role: string }) {
  const stop = useAction();
  return (
    <div className="seeingAsBanner" role="note">
      <span>
        <b>
          You see CARDLOT as {name}
          {role ? ` (${role})` : ""}.
        </b>{" "}
        You can only look: nothing is saved.
      </span>
      <button className="btn2" disabled={stop.busy} onClick={() => void stop.run(stopSeeingAs, openAgain)}>
        Go back to your own
      </button>
      {stop.error ? <span role="alert">{stop.error}</span> : null}
    </div>
  );
}

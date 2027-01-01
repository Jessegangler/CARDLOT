// At the top of an area that works with an outside service (#440): nothing while it's connected, and a note with the
// button that fixes it when it isn't connected, stopped working, or someone stopped before the last step. One note for
// each area. lib/connectionNotes.test.ts fails when an area leaves it out.

import { useEffect, useState } from "react";
import { mayFollow } from "./access";
import { getJson } from "./apiClient";
import {
  CONNECTION_NAMES,
  CONNECTIONS_TAB,
  FILE_NAMES,
  fileGuideOf,
  guideOf,
  type Connection,
  type FileService,
} from "./connections";
import { usesChannel } from "./features";
import { goTo } from "./goTo";
import { NotConnected, NotUsed } from "./NotConnected";
import { can } from "./whoIsIn";

interface State {
  key: Connection;
  /** "by_file": the bank, when someone brings in its files. Then there is nothing to say. */
  state: "not_connected" | "by_file" | "not_checked" | "connected" | "broken";
  /** eBay: signed in, but what every listing uses isn't picked. */
  unfinished: boolean;
}

/** What the server answers, once. A note is an extra: when the server can't say, it stays away. */
function useAnswer<T>(path: string | null): T | null {
  const [answer, setAnswer] = useState<T | null>(null);
  useEffect(() => {
    if (!path) return;
    let here = true;
    getJson<T>(path).then(
      (found) => here && setAnswer(found),
      () => undefined,
    );
    return () => {
      here = false;
    };
  }, [path]);
  return answer;
}

/** `what`: a full sentence on what comes once it is connected. */
export function ConnectionNote({ to, what }: { to: Connection; what: string }) {
  const states = useAnswer<State[]>(usesChannel(to) ? "/api/connections/states" : null);
  const now = states?.find((each) => each.key === to);
  if (!now || !usesChannel(to)) return null;
  if (now.state === "not_connected") return <NotConnected kind="connect" what={what} needs={[to]} />;
  if (now.state === "broken") return <BrokenNote to={to} />;
  if (to === "ebay" && now.unfinished && can("connect") && can("business")) {
    return (
      <div className="not-connected not-connected-service" role="note">
        <div>
          <b>One thing is left for eBay.</b>
          <div>Choose the policies every listing uses, and cards can be listed.</div>
        </div>
        <button className="btn" onClick={() => goTo(guideOf("ebay"))}>
          Choose policies
        </button>
      </div>
    );
  }
  return null;
}

/** A connection that stopped working. `problem`: what the service said, where the page knows it. */
export function BrokenNote({ to, problem }: { to: Connection; problem?: string }) {
  const mayFix = can("connect") && mayFollow(CONNECTIONS_TAB);
  return (
    <div className="not-connected not-connected-service not-connected-broken" role="note">
      <div>
        <b>The connection to {CONNECTION_NAMES[to].to} needs you.</b>
        <div>{problem || "It stopped working, so nothing new comes in until it is fixed."}</div>
      </div>
      {mayFix ? (
        // The page, not the guide: it says what went wrong, with the button for just that.
        <button className="btn" onClick={() => goTo(CONNECTIONS_TAB)}>
          See what to do
        </button>
      ) : (
        <span>Ask the owner to fix it.</span>
      )}
    </div>
  );
}

/** The same for what comes in as a file, until the first one is in. */
export function FileNote({ from }: { from: FileService }) {
  const files = useAnswer<{ key: FileService; newest: string | null }[]>(
    usesChannel(from) && can("see_books") ? "/api/connections/files" : null,
  );
  const found = files?.find((each) => each.key === from);
  if (!found || found.newest || !usesChannel(from)) return null;
  const { file, what } = FILE_NAMES[from];
  return (
    <div className="not-connected not-connected-service" role="note">
      <div>
        <b>No {file} yet.</b>
        <div>{what}</div>
      </div>
      {can("keep_books") ? (
        <button className="btn" onClick={() => goTo(fileGuideOf(from))}>
          Bring in a file
        </button>
      ) : (
        <span>Ask the owner to bring one in.</span>
      )}
      <NotUsed services={[from]} />
    </div>
  );
}

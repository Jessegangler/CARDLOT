// Settings › Account, "Where you're signed in" (#438): your own open sessions, and a button that ends the others.

import { useEffect, useState } from "react";
import { ApiError, getJson, postJson } from "../../lib/apiClient";
import { when } from "./backupTimes";

interface SignedInPlace {
  id: number;
  /** Such as "Chrome on Windows". This, the address and the time are null for a session from before they were kept. */
  browser: string | null;
  address: string | null;
  started_at: string | null;
  this_one: boolean;
}

const loadPlaces = () => getJson<SignedInPlace[]>("/api/auth/sessions");

const reason = (problem: unknown) =>
  problem instanceof ApiError ? problem.message : "Something went wrong. Try again.";

const about = (place: SignedInPlace) =>
  [place.started_at ? `Since ${when(place.started_at)}` : null, place.address ? `address ${place.address}` : null]
    .filter(Boolean)
    .join(" · ");

export function SignedInPlaces({ say }: { say: (text: string) => void }) {
  const [places, setPlaces] = useState<SignedInPlace[] | null>(null);
  const [ending, setEnding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    loadPlaces().then(setPlaces, (problem) => setError(reason(problem)));
  }, []);

  const signOutOthers = async () => {
    setEnding(true);
    setError(null);
    try {
      await postJson("/api/auth/sign-out-others", {});
      setPlaces(await loadPlaces());
      say("Signed out everywhere else.");
    } catch (problem) {
      setError(reason(problem));
    }
    setEnding(false);
  };

  return (
    <>
      <div className="set-row">
        <div>
          <b>Where you&apos;re signed in</b>
          <div className="set-about">Don&apos;t know one of these? Sign out the others, then change your password.</div>
        </div>
      </div>
      {places ? (
        <ul className="set-places">
          {places.map((place) => (
            <li key={place.id}>
              {place.browser ?? "Unknown browser"}
              {place.this_one ? <b> (this one)</b> : null}
              <div className="set-about">{about(place)}</div>
            </li>
          ))}
        </ul>
      ) : null}
      {error ? (
        <div role="alert" className="set-error">
          {error}
        </div>
      ) : null}
      <div>
        <button className="btn2" disabled={ending || !places?.some((place) => !place.this_one)} onClick={signOutOthers}>
          Sign out everywhere else
        </button>
      </div>
    </>
  );
}

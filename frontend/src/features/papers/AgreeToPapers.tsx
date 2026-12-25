// "I agree", for the owner: at the first sign-in, and after a paper changed (#448). The server keeps who agreed to which
// version, and when. Before a new version counts it can wait; after that only agreeing or logging out is left.

import { useEffect, useState } from "react";
import { Overlay } from "../../lib/Overlay";
import { agreeToPapers, longDay, paperAddress, papersToAgree, type Paper } from "./papersApi";
import "./papers.css";

export function AgreeToPapers({ logOut }: { logOut: () => void }) {
  const [asked, setAsked] = useState<Paper[]>([]);
  const [today, setToday] = useState("");
  const [ticked, setTicked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let current = true;
    papersToAgree().then(
      (answer) => {
        if (!current) return;
        setAsked(answer.to_agree ?? []);
        setToday(answer.today);
      },
      () => undefined, // Offline, or signed out meanwhile: it is asked the next time.
    );
    return () => {
      current = false;
    };
  }, []);

  if (!asked.length) return null;
  const canWait = asked.every((paper) => paper.counts_from > today);

  const agree = async () => {
    setBusy(true);
    setError("");
    try {
      await agreeToPapers(asked);
      setAsked([]);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "That did not work. Try again.");
    }
    setBusy(false);
  };

  return (
    <Overlay label="Please read and agree">
      <div className="card paper-agree">
        <h2 className="h2">Please read and agree</h2>
        <ul>
          {asked.map((paper) => (
            <li key={paper.key}>
              <a href={paperAddress(paper.key, paper.counts_from)} target="_blank" rel="noreferrer">
                {paper.title}
              </a>
              {paper.counts_from > today ? ` (counts from ${longDay(paper.counts_from)})` : null}
              {paper.what_changed ? <div className="paper-day">What changed: {paper.what_changed}</div> : null}
            </li>
          ))}
        </ul>
        <p>
          What we keep and why is in the{" "}
          <a href={paperAddress("privacy")} target="_blank" rel="noreferrer">
            Privacy policy
          </a>
          .
        </p>
        <label className="paper-tick">
          <input type="checkbox" checked={ticked} onChange={(e) => setTicked(e.target.checked)} />I read these, and I
          agree for my business.
        </label>
        {error ? <p role="alert">{error}</p> : null}
        <div className="paper-buttons">
          <button className="btn" disabled={!ticked || busy} onClick={agree}>
            I agree
          </button>
          {canWait ? (
            <button className="btn2" onClick={() => setAsked([])}>
              Later
            </button>
          ) : (
            <button className="btn2" onClick={logOut}>
              Log out
            </button>
          )}
        </div>
      </div>
    </Overlay>
  );
}

// One of the papers on a page of its own, such as #/papers/privacy. It opens without signing in: eBay wants the privacy
// policy to be public, and people read these before they sign up (#448).

import { useEffect, useState } from "react";
import { longDay, paperAddress, readPaper, type PaperText as PaperWithText } from "./papersApi";
import { PaperLinks } from "./PaperLinks";
import { PaperText } from "./PaperText";
import "./papers.css";

export function PaperPage({ paperKey, version }: { paperKey: string; version?: string }) {
  const [paper, setPaper] = useState<PaperWithText | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let current = true;
    readPaper(paperKey, version).then(
      (found) => {
        if (!current) return;
        setPaper(found);
        setError("");
        window.scrollTo(0, 0);
      },
      (problem) => current && setError(problem instanceof Error ? problem.message : "That did not work. Try again."),
    );
    return () => {
      current = false;
    };
  }, [paperKey, version]);

  return (
    <div className="th-light fits-phone paper-page">
      <main className="card paper">
        <a href="#/">‹ CARDLOT</a>
        {error ? <p role="alert">{error}</p> : null}
        {paper ? (
          <>
            <h1>{paper.title}</h1>
            <p className="paper-day">
              {paper.is_draft
                ? "Not final yet, so it doesn't count yet."
                : `Counts from ${longDay(paper.counts_from)}.`}
            </p>
            {paper.what_changed ? (
              <p>
                <b>What changed:</b> {paper.what_changed}
              </p>
            ) : null}
            <PaperText text={paper.text} />
            {paper.versions.length > 1 ? (
              <>
                <h2>Every version</h2>
                <ul>
                  {paper.versions.map((day) => (
                    <li key={day}>
                      {day === paper.counts_from ? (
                        `${longDay(day)} (this one)`
                      ) : (
                        <a href={paperAddress(paper.key, day)}>{longDay(day)}</a>
                      )}
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
          </>
        ) : null}
      </main>
      <PaperLinks />
    </div>
  );
}

// The cards on an add-inventory form: the scan bar, then one block of boxes per card. New purchase and Bulk add share it.

import "./addCards.css";
import { isSealed } from "../cards/kinds";
import { CardBasics, CardMore, ScanNote } from "./CardEntryFields";
import {
  entryProblems,
  newEntry,
  placeScans,
  type CardEntry,
  type CardPictures,
  type SharedFields,
} from "./cardEntryLogic";
import { readIntoEntry } from "./cardScanApi";
import { ScanBar } from "./ScanBar";

interface Props {
  entries: CardEntry[];
  /** Takes an update instead of a list, because a scan's answer arrives after other things have changed. */
  change: (update: (entries: CardEntry[]) => CardEntry[]) => void;
  shared?: SharedFields;
  /** Many cards: keep the optional boxes behind one line. Otherwise they are open. */
  many: boolean;
  /** Ask how many cards a row holds, for groups of cheap similar cards. */
  askCount: boolean;
  /** What the price box asks for: a card a partner puts in was not bought. */
  priceLabel?: string;
  /** What a row still needs, when that isn't what a purchase needs. */
  problemsOf?: (entry: CardEntry) => string[];
}

export function CardEntryList(props: Props) {
  const { entries, change, shared, many, askCount, priceLabel = "Price paid", problemsOf = entryProblems } = props;
  const changeOne = (id: string) => (update: (entry: CardEntry) => CardEntry) =>
    change((all) => all.map((entry) => (entry.id === id ? update(entry) : entry)));

  const addScans = (scans: CardPictures[]) => {
    const { entries: next, placed } = placeScans(entries, scans, shared);
    change(() => next);
    for (const { id, pictures } of placed) void readIntoEntry(pictures, changeOne(id));
  };
  const addBlank = (count: number) =>
    change((all) => [...all, ...Array.from({ length: count }, () => newEntry(shared))]);

  return (
    <div>
      <ScanBar onScans={addScans} />
      {entries.map((entry, index) => {
        const name = `Card ${index + 1}`;
        const missing = problemsOf(entry);
        // A box to check must not stay hidden. This goes by the scan, so fixing the box doesn't fold it away again.
        const open = !many || Boolean(entry.reading?.unsure.length);
        const more = <CardMore entry={entry} name={name} change={changeOne(entry.id)} startOpen={open} />;
        return (
          <section key={entry.id} aria-label={name} className={missing.length ? "entry entry-missing" : "entry"}>
            <div className="entry-head">
              <strong>{name}</strong>
              <span className="entry-note">
                {missing.length ? `Still needs: ${missing.join(", ")}` : "Ready to save"}
              </span>
              <button
                className="btn2"
                aria-label={`Remove card ${index + 1}`}
                onClick={() => change((all) => all.filter((each) => each.id !== entry.id))}
              >
                Remove
              </button>
            </div>
            <ScanNote entry={entry} />
            <div className="entry-grid">
              <CardBasics
                entry={entry}
                name={name}
                change={changeOne(entry.id)}
                askCount={askCount || isSealed(entry.kind)}
                priceLabel={priceLabel}
              />
            </div>
            {many ? (
              <details className="entry-more" open={open}>
                <summary>Pictures, card details, grading, selling and notes</summary>
                {more}
              </details>
            ) : (
              more
            )}
          </section>
        );
      })}
      <div className="scan-bar-buttons">
        <button className="btn2" onClick={() => addBlank(1)}>
          + Add a card
        </button>
        {many ? (
          <button className="btn2" onClick={() => addBlank(5)}>
            + Add 5 cards
          </button>
        ) : null}
      </div>
    </div>
  );
}

// Help (#452): opens at the guide for the page someone is on. All the other guides are one click or a search away.

import { useEffect, useRef, useState } from "react";
import { Overlay } from "../../lib/Overlay";
import { useEscape } from "../../lib/useEscape";
import { StepPicture } from "../settings/StepPicture";
import { useLoad } from "../bookkeeping/useLoad";
import { AskUs } from "./AskUs";
import { loadHelpDesk, type AskedKind } from "./askApi";
import { guidesForMe, guidesForPage, hasEveryWord, searchGuides, type HelpGuide } from "./guides";
import { BOOK_WORDS } from "./words";
import "../settings/connections.css"; // the look of a StepPicture

interface Props {
  /** The address of the page it was opened on. */
  address: string;
  onClose: () => void;
}

export function HelpWindow({ address, onClose }: Props) {
  const forPage = guidesForPage(address);
  const [open, setOpen] = useState<HelpGuide | null>(forPage.length === 1 ? forPage[0] : null);
  const [asking, setAsking] = useState<AskedKind | null>(null);
  // While someone writes, neither Escape nor a click beside the window may lose it.
  useEscape(!asking, onClose);
  // Without an answer the guides still work, so that is no error to show.
  const desk = useLoad(loadHelpDesk).data;
  const toList = () => {
    setOpen(null);
    setAsking(null);
  };
  return (
    <Overlay label="Help" onClickBeside={asking ? undefined : onClose}>
      <div className="card help">
        <div className="help-top">
          {open || asking ? (
            <button className="btn2" onClick={toList}>
              ‹ All guides
            </button>
          ) : (
            <h2 className="h2">Help</h2>
          )}
          <button className="btn2" onClick={onClose}>
            Close
          </button>
        </div>
        {asking && desk ? (
          <AskUs key={asking} kind={asking} address={address} desk={desk} />
        ) : open ? (
          <OneGuide guide={open} address={address} onClose={onClose} />
        ) : (
          <AllGuides forPage={forPage} open={setOpen} />
        )}
        {desk?.can_ask && !asking ? (
          <div className="help-ask">
            <button className="btn" onClick={() => setAsking("question")}>
              Ask us
            </button>
            <button className="btn2" onClick={() => setAsking("idea")}>
              Something&apos;s missing
            </button>
          </div>
        ) : null}
      </div>
    </Overlay>
  );
}

function AllGuides({ forPage, open }: { forPage: HelpGuide[]; open: (guide: HelpGuide) => void }) {
  const [search, setSearch] = useState("");
  const searching = search.trim() !== "";
  const mine = guidesForMe();
  const found = searching ? searchGuides(mine, search.trim()) : mine.filter((guide) => !forPage.includes(guide));
  const words = Object.entries(BOOK_WORDS).filter(([word, meaning]) =>
    hasEveryWord(`${word} ${meaning}`, search.trim()),
  );
  return (
    <>
      <input
        className="in"
        type="search"
        aria-label="Search the guides"
        placeholder="What do you want to do?"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />
      {searching ? null : <GuideList title="On this page" guides={forPage} open={open} />}
      <GuideList title={searching || !forPage.length ? "Guides" : "All other guides"} guides={found} open={open} />
      {words.length ? (
        <section>
          <h3>Words in the books</h3>
          <dl className="help-words">
            {words.map(([word, meaning]) => (
              <div key={word}>
                <dt>{word}</dt>
                <dd>{meaning}</dd>
              </div>
            ))}
          </dl>
        </section>
      ) : null}
      {searching && !found.length && !words.length ? (
        <p role="status">Nothing found for “{search.trim()}”. Try one other word, such as “bank” or “show”.</p>
      ) : null}
    </>
  );
}

interface ListProps {
  title: string;
  guides: HelpGuide[];
  open: (guide: HelpGuide) => void;
}

function GuideList({ title, guides, open }: ListProps) {
  if (!guides.length) return null;
  return (
    <section>
      <h3>{title}</h3>
      <ul className="help-list">
        {guides.map((guide) => (
          <li key={guide.key}>
            <button onClick={() => open(guide)}>{guide.title} ›</button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function OneGuide({ guide, address, onClose }: { guide: HelpGuide; address: string; onClose: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null);
  // The keyboard and a screen reader start at the guide, not at the button that is gone.
  useEffect(() => heading.current?.focus(), [guide]);
  const isHere = guidesForPage(address).includes(guide);
  return (
    <article>
      <h2 className="h2" ref={heading} tabIndex={-1}>
        {guide.title}
      </h2>
      {guide.before ? <p>{withBold(guide.before)}</p> : null}
      {isHere ? null : (
        <a className="btn2 help-go" href={`#/${guide.pages[0]}`} onClick={onClose}>
          Go to that page
        </a>
      )}
      <ol className="help-steps">
        {guide.steps.map(({ text, picture }) => (
          <li key={text}>
            {withBold(text)}
            {picture ? <StepPicture {...picture} /> : null}
          </li>
        ))}
      </ol>
      {guide.after ? <p>{withBold(guide.after)}</p> : null}
    </article>
  );
}

/** Every second part stood between two stars. */
const withBold = (text: string) =>
  text.split("**").map((part, index) => (index % 2 ? <b key={index}>{part}</b> : part));

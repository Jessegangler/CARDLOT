// The links to the papers, at the bottom of every page (#448). A new tab, so nothing that is being typed is lost.

import { PAPER_LINKS, paperAddress } from "./papersApi";
import "./papers.css";

export function PaperLinks() {
  return (
    <footer className="paper-links">
      {Object.entries(PAPER_LINKS).map(([key, label]) => (
        <a key={key} href={paperAddress(key)} target="_blank" rel="noreferrer">
          {label}
        </a>
      ))}
    </footer>
  );
}

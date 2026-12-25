import type { ReactNode } from "react";
import { SlidingRow } from "./SlidingRow";

interface PageMenuProps {
  title: string;
  pages: { key: string; label: string }[];
  open: string;
  goTo: (key: string) => void;
  /** More at the end of the menu. */
  children?: ReactNode;
}

/** The pages of one part of CARDLOT: a menu at the left, and on a phone one line above the page (theme/phone.css). */
export function PageMenu({ title, pages, open, goTo, children }: PageMenuProps) {
  return (
    <nav className="page-menu" aria-label={title}>
      <div className="lbl page-menu-title">{title}</div>
      <SlidingRow className="page-menu-pages" open={open}>
        {pages.map(({ key, label }) => (
          <button
            key={key}
            className={key === open ? "sp spOn" : "sp"}
            aria-current={key === open ? "page" : undefined}
            onClick={() => goTo(key)}
          >
            {label}
          </button>
        ))}
        {children}
      </SlidingRow>
    </nav>
  );
}

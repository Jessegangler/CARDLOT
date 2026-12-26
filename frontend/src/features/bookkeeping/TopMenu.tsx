/**
 * The bookkeeping top bar, laid out like Xero's: the business name (with its own menu), then Home, Sales,
 * Reporting, Accounting and Tax. Clicking a menu drops down its items. A dropdown closes on a pick, on Escape,
 * or on a click anywhere else.
 */

import { useEffect, useRef, useState } from "react";
import { collectsSalesTax } from "../../lib/salesTax";
import { SlidingRow } from "../../lib/SlidingRow";
import { booksApi } from "./api";
import {
  MENUS,
  menuOf,
  ORGANISATION_MENU,
  payoutPlatforms,
  type BooksTab,
  type GoTo,
  type MenuItem,
} from "./navigation";
import { useLoad } from "./useLoad";

/** One clickable line in a dropdown. */
interface DropdownItem {
  label: string;
  onSelect: () => void;
}

export function TopMenu({
  organisation,
  current,
  go,
  onSignOut,
}: {
  organisation: string;
  current: BooksTab;
  go: GoTo;
  /** Leave it out while sign-in is off. */
  onSignOut?: () => void;
}) {
  const [openLabel, setOpenLabel] = useState<string | null>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const currentMenu = menuOf(current);
  // Without eBay and Whatnot (#492), Payouts stays only while there are payouts to look at.
  const noPlatform = payoutPlatforms().length === 0;
  const pastPayouts = useLoad(async () => (noPlatform ? booksApi.payouts() : null));
  const isOffered = ({ tab }: MenuItem) => {
    if (tab === "payouts") return !noPlatform || Boolean(pastPayouts.data?.length);
    return tab !== "sales-tax" || collectsSalesTax();
  };

  useEffect(() => {
    if (openLabel === null) return;
    function closeOnOutsideClick(event: MouseEvent) {
      if (!barRef.current?.contains(event.target as Node)) setOpenLabel(null);
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") setOpenLabel(null);
    }
    document.addEventListener("mousedown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("mousedown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [openLabel]);

  /** Menu items open a screen, and close the dropdown first. */
  const toItems = (items: MenuItem[]): DropdownItem[] =>
    items.filter(isOffered).map((item) => ({
      label: item.label,
      onSelect: () => {
        setOpenLabel(null);
        go(item.tab, item.focus);
      },
    }));
  const toggle = (label: string) => () => setOpenLabel(label === openLabel ? null : label);

  // While sign-in is off (no onSignOut) the browser signs itself straight back in, so there is nothing to sign out of.
  const signOut = onSignOut
    ? { label: "Sign out", onSelect: onSignOut }
    : { label: "Sign-in is off while we test", onSelect: () => setOpenLabel(null) };
  const organisationSections = [...ORGANISATION_MENU.map(toItems), [signOut]];

  return (
    <div ref={barRef}>
      {/* One line that slides on a phone; the dropdowns hang under the whole bar there (bookkeeping.css). */}
      <SlidingRow className="xMenus" open={currentMenu?.label ?? ""}>
        <Dropdown
          label={organisation}
          className="xOrg"
          isOpen={openLabel === organisation}
          onToggle={toggle(organisation)}
          sections={organisationSections}
        />
        {MENUS.map((menu) => {
          const className = menu === currentMenu || menu.label === openLabel ? "xMenu xMenuOn" : "xMenu";
          const home = menu.home;
          if (home) {
            return (
              <button
                key={menu.label}
                className={className}
                aria-current={menu === currentMenu ? "page" : undefined}
                onClick={() => go(home)}
              >
                {menu.label}
              </button>
            );
          }
          return (
            <Dropdown
              key={menu.label}
              label={menu.label}
              className={className}
              isCurrent={menu === currentMenu}
              isOpen={menu.label === openLabel}
              onToggle={toggle(menu.label)}
              sections={(menu.sections ?? []).map(toItems)}
            />
          );
        })}
      </SlidingRow>
    </div>
  );
}

function Dropdown({
  label,
  className,
  isCurrent,
  isOpen,
  onToggle,
  sections,
}: {
  label: string;
  className: string;
  /** The open screen is under this menu. */
  isCurrent?: boolean;
  isOpen: boolean;
  onToggle: () => void;
  sections: DropdownItem[][];
}) {
  return (
    <div className="xMenuWrap">
      <button
        className={className}
        aria-current={isCurrent ? "page" : undefined}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        onClick={onToggle}
      >
        {label} <span className="xCaret">▾</span>
      </button>
      {isOpen ? (
        <div className="xDrop" role="menu" aria-label={label}>
          {sections.map((items, index) => (
            <div key={index} className="xDropSection">
              {items.map((item) => (
                <button key={item.label} role="menuitem" className="xDropItem" onClick={item.onSelect}>
                  {item.label}
                </button>
              ))}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

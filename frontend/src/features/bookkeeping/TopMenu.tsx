/**
 * The bookkeeping top bar: Home, Sales, Reporting, Accounting, Tax. Clicking a menu drops down its screens,
 * laid out like Xero's menus. The dropdown closes on a pick, on Escape, or on a click anywhere else.
 */

import { useEffect, useRef, useState } from "react";
import { MENUS, menuOf, type BooksTab, type GoTo, type Menu } from "./navigation";

export function TopMenu({ current, go }: { current: BooksTab; go: GoTo }) {
  const [openLabel, setOpenLabel] = useState<string | null>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const currentMenu = menuOf(current);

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

  function pick(...destination: Parameters<GoTo>) {
    setOpenLabel(null);
    go(...destination);
  }

  return (
    <div className="xMenus" ref={barRef}>
      {MENUS.map((menu) => (
        <TopMenuEntry
          key={menu.label}
          menu={menu}
          isCurrent={menu === currentMenu}
          isOpen={menu.label === openLabel}
          onToggle={() => setOpenLabel(menu.label === openLabel ? null : menu.label)}
          onPick={pick}
        />
      ))}
    </div>
  );
}

function TopMenuEntry({
  menu,
  isCurrent,
  isOpen,
  onToggle,
  onPick,
}: {
  menu: Menu;
  isCurrent: boolean;
  isOpen: boolean;
  onToggle: () => void;
  onPick: GoTo;
}) {
  const className = isCurrent || isOpen ? "xMenu xMenuOn" : "xMenu";
  if (menu.home) {
    const home = menu.home;
    return (
      <button className={className} onClick={() => onPick(home)}>
        {menu.label}
      </button>
    );
  }
  return (
    <div className="xMenuWrap">
      <button className={className} aria-haspopup="menu" aria-expanded={isOpen} onClick={onToggle}>
        {menu.label} <span className="xCaret">▾</span>
      </button>
      {isOpen ? (
        <div className="xDrop" role="menu" aria-label={menu.label}>
          {(menu.sections ?? []).map((items, index) => (
            <div key={index} className="xDropSection">
              {items.map((item) => (
                <button
                  key={item.label}
                  role="menuitem"
                  className="xDropItem"
                  onClick={() => onPick(item.tab, item.focus)}
                >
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

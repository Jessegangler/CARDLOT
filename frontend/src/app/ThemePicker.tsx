// The Theme row and its four choices. The waffle menu and the account menu both show it, so a partner finds it in
// either place; only one of those menus is open at a time, and each closes the choices when it opens.

import type { Item, ViewProps } from "./types";
import { css } from "../lib/css";
import "./themePicker.css";

interface ThemePickerProps extends ViewProps {
  /** Set to "menuitem" inside an element with role="menu". */
  role?: "menuitem";
}

export function ThemePicker({ v, role }: ThemePickerProps) {
  return (
    <>
      <button role={role} className="sp themeRow" aria-expanded={!!v.themePickOpen} onClick={v.toggleThemePick}>
        <span>Theme</span>
        <span className="themeCurrent">
          <span className="themeCurrentSwatch" style={{ background: v.curSwatch }}></span>
          {v.curThemeName} {v.themeArrow}
        </span>
      </button>
      {v.themePickOpen ? (
        <div className="fadeIn themeChoices">
          {(v.themeOpts ?? []).map((theme: Item) => (
            <button key={theme.l} onClick={theme.go} aria-pressed={theme.on} style={css(theme.style)}>
              <span className="themeChoiceSwatch" style={{ background: theme.swatch }}></span>
              <span className="themeChoiceName">{theme.l}</span>
            </button>
          ))}
        </div>
      ) : null}
    </>
  );
}

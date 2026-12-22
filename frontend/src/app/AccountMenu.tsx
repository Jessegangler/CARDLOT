// The round account button at the top right and its menu (#177): who is signed in, their picture, the theme and the
// Settings pages. It took over the gear's menu. Log out shows only while sign-in is on.

import { Fragment, useRef } from "react";
import type { Item, ViewProps } from "./types";
import { css } from "../lib/css";
import { Avatar } from "../lib/Avatar";
import { useClickAway } from "../lib/useClickAway";
import "./accountMenu.css";

const PICTURE_TYPES = "image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif";

export function AccountMenu({ v }: ViewProps) {
  const open = !!v.settingsMenuOpen;
  const menu = useClickAway(open, v.closeSettingsMenu);
  const picker = useRef<HTMLInputElement>(null);
  const name = String(v.meName ?? "");
  const isApprover = v.role === "approver";
  const go = (tab: string) => () => v.openSettings(tab);

  return (
    <div className="acctMenuWrap">
      <button
        className="nb acctButton"
        aria-label={`Account menu for ${name}`}
        aria-haspopup="menu"
        aria-expanded={open}
        ref={menu}
        onClick={v.toggleSettingsMenu}
      >
        <Avatar name={name} url={v.mePicture} className="acctAvatar" />
      </button>
      {open ? (
        <div ref={menu} className="card acctMenu" role="menu" aria-label="Account">
          <div className="acctWho">
            <Avatar name={name} url={v.mePicture} className="acctAvatar acctAvatarBig" />
            <div>
              <b>{name}</b>
              <div className="acctRole">{v.meRole}</div>
            </div>
          </div>
          <input
            ref={picker}
            type="file"
            accept={PICTURE_TYPES}
            hidden
            aria-label="Choose a picture"
            onChange={(e) => {
              v.changePicture(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          <button role="menuitem" className="sp" onClick={() => picker.current?.click()}>
            {v.mePicture ? "Change picture" : "Add a picture"}
          </button>
          {v.mePicture ? (
            <button role="menuitem" className="sp" onClick={v.dropPicture}>
              Remove picture
            </button>
          ) : null}
          <div className="acctLine" />
          <button role="menuitem" className="sp" onClick={go("account")}>
            My account
          </button>
          <button role="menuitem" className="sp" onClick={go("notifications")}>
            Notification settings
          </button>
          <button
            role="menuitem"
            className="sp"
            aria-expanded={!!v.themePickOpen}
            onClick={v.toggleThemePick}
            style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}
          >
            <span>Theme</span>
            <span style={{ display: "flex", gap: "8px", alignItems: "center", color: "var(--muted)" }}>
              <span className="acctSwatch" style={{ background: v.curSwatch }}></span>
              {v.curThemeName} {v.themeArrow}
            </span>
          </button>
          {v.themePickOpen ? (
            <div className="fadeIn acctThemes">
              {(v.themeOpts ?? []).map((t: Item, tIndex: number) => (
                <Fragment key={tIndex}>
                  <button onClick={t.go} aria-pressed={t.on} style={css(t.style)}>
                    <span className="acctThemeSwatch" style={{ background: t.swatch }}></span>
                    <span style={{ display: "block", font: "700 12px Inter", marginTop: "6px" }}>{t.l}</span>
                  </button>
                </Fragment>
              ))}
            </div>
          ) : null}
          {isApprover ? (
            <>
              <button role="menuitem" className="sp" onClick={go("users")}>
                Users and roles
              </button>
              <button role="menuitem" className="sp" onClick={go("backups")}>
                Backups
              </button>
            </>
          ) : null}
          <div className="acctLine" />
          {v.signInOn ? (
            <button role="menuitem" className="sp" onClick={v.goLogin}>
              Log out
            </button>
          ) : (
            <div className="acctNote">Sign-in is off while we test</div>
          )}
        </div>
      ) : null}
    </div>
  );
}

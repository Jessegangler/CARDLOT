// The round account button at the top right and its menu (#177): who is signed in, their picture, the theme and the
// Settings pages. It took over the gear's menu. Log out shows only while sign-in is on.

import { useRef, useState, type CSSProperties } from "react";
import type { ViewProps } from "./types";
import { WhatsNew } from "../features/whatsNew/WhatsNew";
import { Avatar } from "../lib/Avatar";
import { can } from "../lib/whoIsIn";
import { useClickAway } from "../lib/useClickAway";
import { ThemePicker } from "./ThemePicker";
import "./accountMenu.css";

const PICTURE_TYPES = "image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif";

export function AccountMenu({ v }: ViewProps) {
  const open = !!v.settingsMenuOpen;
  const menu = useClickAway(open, v.closeSettingsMenu);
  const picker = useRef<HTMLInputElement>(null);
  const [readingNews, setReadingNews] = useState(false);
  const name = String(v.accountName ?? "");
  const go = (tab: string) => () => v.openSettings(tab);

  return (
    <div className="acctMenuWrap" style={{ "--account-color": v.accountColor } as CSSProperties}>
      <button
        className="nb acctButton"
        aria-label={`Account menu for ${name}`}
        aria-haspopup="menu"
        aria-expanded={open}
        ref={menu}
        onClick={v.toggleSettingsMenu}
      >
        <Avatar name={name} url={v.accountPicture} className="acctAvatar" />
      </button>
      {open ? (
        <div ref={menu} className="card acctMenu" role="menu" aria-label="Account">
          <div className="acctWho">
            <Avatar name={name} url={v.accountPicture} className="acctAvatar acctAvatarBig" />
            <div>
              <b>{name}</b>
              <div className="acctRole">{v.meRole}</div>
            </div>
          </div>
          {v.canChangePicture ? (
            <>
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
                {v.accountPicture ? "Change picture" : "Add a picture"}
              </button>
              {v.accountPicture ? (
                <button role="menuitem" className="sp" onClick={v.dropPicture}>
                  Remove picture
                </button>
              ) : null}
            </>
          ) : null}
          <div className="acctLine" />
          <button role="menuitem" className="sp" onClick={go("account")}>
            My account
          </button>
          <button role="menuitem" className="sp" onClick={go("notifications")}>
            Notification settings
          </button>
          <ThemePicker v={v} role="menuitem" />
          {can("people") ? (
            <button role="menuitem" className="sp" onClick={go("users")}>
              Users and roles
            </button>
          ) : null}
          {can("account") ? (
            <button role="menuitem" className="sp" onClick={go("backups")}>
              Backups
            </button>
          ) : null}
          <button
            role="menuitem"
            className="sp"
            onClick={() => {
              v.closeSettingsMenu();
              setReadingNews(true);
            }}
          >
            What's new
          </button>
          <div className="acctLine" />
          {v.switchBusiness ? (
            <button role="menuitem" className="sp" onClick={v.switchBusiness}>
              Switch business
            </button>
          ) : null}
          {v.signInOn ? (
            <button role="menuitem" className="sp" onClick={v.goLogin}>
              Log out
            </button>
          ) : (
            <div className="acctNote">Sign-in is off while we test</div>
          )}
        </div>
      ) : null}
      {readingNews ? <WhatsNew onClose={() => setReadingNews(false)} /> : null}
    </div>
  );
}

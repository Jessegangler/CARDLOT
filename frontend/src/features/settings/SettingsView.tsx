// Settings (the gear in the top bar): the tab strip, and one file per page (NotificationsTab, AccountTab, UsersTab,
// BackupsTab). Every page saves to the server; what still needs a connection says so.

import type { ViewProps } from "../../app/types";
import { AccountTab } from "./AccountTab";
import { BackupsTab } from "./BackupsTab";
import { NotificationsTab } from "./NotificationsTab";
import "./settings.css";
import { UsersTab } from "./UsersTab";

export const SETTINGS_TABS = [
  ["notifications", "Notification settings"],
  ["account", "Account and password"],
  ["users", "Users and roles"],
  ["backups", "Backups"],
] as const;
export type SettingsTab = (typeof SETTINGS_TABS)[number][0];

export function SettingsView({ v }: ViewProps) {
  const tab = (v.settingsTab ?? "notifications") as SettingsTab;
  const say = v.saySettings as (text: string) => void;
  const isApprover = String(v.role ?? "") === "approver";

  return (
    <main className="set-page">
      <div>
        <h1 className="h2">Settings</h1>
      </div>
      <div className="set-tabs" role="tablist">
        {SETTINGS_TABS.map(([key, label]) => (
          <button
            key={key}
            role="tab"
            aria-selected={tab === key}
            className={tab === key ? "acctTab acctTabOn" : "acctTab"}
            onClick={() => v.openSettings(key)}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "notifications" ? <NotificationsTab say={say} /> : null}
      {tab === "account" ? (
        <AccountTab me={String(v.meName ?? "")} say={say} renamed={v.setMeName} signInOn={!!v.signInOn} />
      ) : null}
      {tab === "users" ? <UsersTab isApprover={isApprover} say={say} /> : null}

      {tab === "backups" ? <BackupsTab say={say} /> : null}
    </main>
  );
}

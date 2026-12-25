// Settings (the gear in the top bar): the tab strip, and one file per page (NotificationsTab, AccountTab, UsersTab,
// BackupsTab). Every page saves to the server; what still needs a connection says so.

import type { ViewProps } from "../../app/types";
import { DevelopmentTab, DevelopmentTabButton } from "../development/DevelopmentTab"; // DEVELOPMENT TOOLS: delete with the other marked lines
import { mayOpen } from "../../lib/access";
import { SlidingRow } from "../../lib/SlidingRow";
import { can } from "../../lib/whoIsIn";
import { AccountTab } from "./AccountTab";
import { BoardColors } from "./BoardColors";
import { BackupsTab } from "./BackupsTab";
import { BusinessTab } from "./BusinessTab";
import { CardlotVersion } from "./CardlotVersion";
import { ConnectionsTab } from "./ConnectionsTab";
import { NotificationsTab } from "./NotificationsTab";
import "./settings.css";
import { UsersTab } from "./UsersTab";

export const SETTINGS_TABS = [
  ["notifications", "Notification settings"],
  ["account", "Account and password"],
  ["users", "Users and roles"],
  ["business", "My business"],
  ["backups", "Backups"],
  ["connections", "Connections"],
] as const;
/** What the Backups page is called for someone who only sees the version on it. */
const VERSION_ONLY = "CARDLOT version";
export type SettingsTab = (typeof SETTINGS_TABS)[number][0];

export function SettingsView({ v }: ViewProps) {
  const tab = (v.settingsTab ?? "notifications") as SettingsTab;
  const say = v.saySettings as (text: string) => void;
  const development = can("import_cards") && !v.signInOn; // DEVELOPMENT TOOLS: the approver only, while sign-in is off (#258)

  return (
    <main className="page-main page-middle set-page">
      <div>
        <h1 className="h2">Settings</h1>
      </div>
      <SlidingRow className="tab-row" role="tablist" open={v.settingsTab ?? "notifications"}>
        {SETTINGS_TABS.filter(([key]) => mayOpen("settings", key)).map(([key, label]) => (
          <button
            key={key}
            role="tab"
            aria-selected={tab === key}
            className={tab === key ? "acctTab acctTabOn" : "acctTab"}
            onClick={() => v.openSettings(key)}
          >
            {key === "backups" && !can("account") ? VERSION_ONLY : label}
          </button>
        ))}
        {/* DEVELOPMENT TOOLS: this button and the page below go with features/development/ */}
        {development ? (
          <DevelopmentTabButton on={v.settingsTab === "development"} open={() => v.openSettings("development")} />
        ) : null}
      </SlidingRow>

      {tab === "notifications" ? <NotificationsTab say={say} /> : null}
      {tab === "account" ? (
        <AccountTab me={String(v.meName ?? "")} say={say} renamed={v.setMeName} signInOn={!!v.signInOn} />
      ) : null}
      {tab === "account" ? <BoardColors me={String(v.me ?? "")} say={say} /> : null}
      {tab === "users" ? <UsersTab me={v.meId} say={say} /> : null}
      {tab === "business" ? <BusinessTab isApprover={can("business")} say={say} /> : null}

      {tab === "backups" ? <CardlotVersion canUpdate={can("update")} /> : null}
      {tab === "backups" && can("account") ? <BackupsTab say={say} /> : null}
      {tab === "connections" ? <ConnectionsTab /> : null}
      {/* DEVELOPMENT TOOLS */}
      {development && v.settingsTab === "development" ? <DevelopmentTab say={say} /> : null}
    </main>
  );
}

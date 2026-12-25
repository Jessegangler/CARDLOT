// Settings (the gear in the top bar): the tab strip, and one file per page (NotificationsTab, AccountTab, UsersTab,
// BackupsTab). Every page saves to the server; what still needs a connection says so.

import type { ViewProps } from "../../app/types";
import { BetaTestingTab, BetaTestingTabButton } from "../development/BetaTestingTab"; // DEVELOPMENT TOOLS: delete with the other marked lines
import { SlidingRow } from "../../lib/SlidingRow";
import { usePracticeCopy } from "../../lib/usePracticeCopy"; // DEVELOPMENT TOOLS
import { AccountTab } from "./AccountTab";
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
export type SettingsTab = (typeof SETTINGS_TABS)[number][0];

export function SettingsView({ v }: ViewProps) {
  const say = v.saySettings as (text: string) => void;
  const isApprover = String(v.role ?? "") === "approver";
  const canBetaTest = usePracticeCopy() && isApprover; // DEVELOPMENT TOOLS: the approver, in the practice copy (#475)
  const betaTesting = canBetaTest && v.settingsTab === "beta-testing"; // DEVELOPMENT TOOLS
  // Any other address opens the first page, such as Beta testing's in the normal CARDLOT.
  const isPage = betaTesting || SETTINGS_TABS.some(([key]) => key === v.settingsTab);
  const tab = (isPage ? v.settingsTab : "notifications") as SettingsTab;

  return (
    <main className="page-main page-middle set-page">
      <div>
        <h1 className="h2">Settings</h1>
      </div>
      <SlidingRow className="tab-row" role="tablist" open={tab}>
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
        {/* DEVELOPMENT TOOLS: this button and the page below go with features/development/ */}
        {canBetaTest ? <BetaTestingTabButton on={betaTesting} open={() => v.openSettings("beta-testing")} /> : null}
      </SlidingRow>

      {tab === "notifications" ? <NotificationsTab say={say} /> : null}
      {tab === "account" ? (
        <AccountTab me={String(v.meName ?? "")} say={say} renamed={v.setMeName} signInOn={!!v.signInOn} />
      ) : null}
      {tab === "users" ? <UsersTab isApprover={isApprover} say={say} /> : null}
      {tab === "business" ? <BusinessTab isApprover={isApprover} say={say} /> : null}

      {tab === "backups" ? <CardlotVersion canUpdate={v.role !== "accountant"} /> : null}
      {tab === "backups" ? <BackupsTab say={say} /> : null}
      {tab === "connections" ? <ConnectionsTab /> : null}
      {/* DEVELOPMENT TOOLS */}
      {betaTesting ? <BetaTestingTab v={v} /> : null}
    </main>
  );
}

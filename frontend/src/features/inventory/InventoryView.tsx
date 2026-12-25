// Ported from the clickable mockup ("CARDLOT app: rough UI mockup").
// Inventory hub (flowchart page 7).
// The view only renders; every value and handler comes from the view model (v).

import { uses } from "../../lib/features";
import { PageMenu } from "../../lib/PageMenu";
import { can } from "../../lib/whoIsIn";
import type { ViewProps } from "../../app/types";
import { InventoryAnalytics } from "./analytics/InventoryAnalytics";
import { InventoryDashboard } from "./dashboard/InventoryDashboard";
import { InventoryDatabase } from "./InventoryDatabase";
import { ConsignmentTab } from "./consignment/ConsignmentTab";
import { GradingTab } from "./grading/GradingTab";
import { LotTracker } from "./LotTracker";
import { LowValueTab } from "./lowValue/LowValueTab";
import { ReturnsTab } from "./returns/ReturnsTab";
import { SalesTab } from "./SalesTab";
import { SaboSellerButton } from "./saboSeller/SaboSeller";

export function InventoryView({ v }: ViewProps) {
  return (
    <>
      <div style={{ display: "flex", flexWrap: "wrap", flex: "1" }}>
        <PageMenu title="Inventory hub" pages={v.side ?? []} open={v.inventoryPage} goTo={v.openInventoryPage}>
          {uses("ebay") && can("see_cost") ? <SaboSellerButton /> : null}
        </PageMenu>
        <main className="page-main" style={{ flex: "999 1 560px" }}>
          {v.tDash ? <InventoryDashboard v={v} /> : null}
          {v.tDb ? <InventoryDatabase v={v} /> : null}
          {v.tAn ? <InventoryAnalytics v={v} /> : null}
          {v.tLots ? <LotTracker v={v} /> : null}
          {v.tGrading ? <GradingTab v={v} /> : null}
          {v.tConsignment ? <ConsignmentTab v={v} /> : null}
          {v.tLow ? <LowValueTab v={v} /> : null}
          {v.tSales ? <SalesTab openBooks={v.openBooks} /> : null}
          {v.tReturns ? <ReturnsTab v={v} /> : null}
        </main>
      </div>
    </>
  );
}

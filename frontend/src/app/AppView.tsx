// Ported from the clickable mockup ("CARDLOT app: rough UI mockup").
// The whole app: theme wrapper, top bar, every screen and the shared modals.
// The view only renders; every value and handler comes from the view model (v).

import type { ViewProps } from "./types";
import { GradingModal } from "../features/inventory/grading/GradingModal";
import { NewPurchaseModal } from "../features/inventory/purchase/NewPurchaseModal";
import { SaboSeller } from "../features/inventory/saboSeller/SaboSeller";
import { NewSaleModal } from "../features/inventory/sale/NewSaleModal";
import { ShowCashModal } from "../features/inventory/showCash/ShowCashModal";
import { SpreadsheetModal } from "../features/inventory/spreadsheet/SpreadsheetModal";
import { TradeModal } from "../features/inventory/trade/TradeModal";
import { WhatnotShowModal } from "../features/inventory/whatnot/WhatnotShowModal";
import { ExpenseModal } from "../features/operations/expense/ExpenseModal";
import { AskForYes } from "./AskForYes";
import { AppHeader } from "./AppHeader";
import { BookkeepingView } from "../features/bookkeeping/BookkeepingView";
import { BulkAddModal } from "../features/inventory/BulkAddModal";
import { BelowLowestBar } from "../features/inventory/sale/BelowLowestBar";
import { CalendarView } from "../features/calendar/CalendarView";
import { CardBySerial } from "../features/inventory/cards/CardBySerial";
import { CardPeek } from "../features/inventory/cards/CardPeek";
import { CardWindow } from "../features/inventory/cards/CardWindow";
import { EventsView } from "../features/events/EventsView";
import { FoundWindows } from "../features/search/FoundWindows";
import { HomeView } from "../features/home/HomeView";
import { InventoryView } from "../features/inventory/InventoryView";
import { LoginView } from "./LoginView";
import { NotificationsView } from "../features/notifications/NotificationsView";
import { OperationsView } from "../features/operations/OperationsView";
import { PartnerMoneyModal } from "../features/operations/partnerMoney/PartnerMoneyModal";
import { PerformanceView } from "../features/performance/PerformanceView";
import { AgreeToPapers } from "../features/papers/AgreeToPapers";
import { PaperLinks } from "../features/papers/PaperLinks";
import { PasswordAgain } from "./PasswordAgain";
import { ClosingBanner } from "./ClosingBanner";
import { LookingAroundBanner } from "./LookingAroundBanner";
import { isLookingAround } from "../lib/lookingAround";
import { PracticeCopyBanner } from "./PracticeCopyBanner";
import { DoubleSaleAlert } from "../features/sabo/DoubleSaleAlert";
import { SaboView } from "../features/sabo/SaboView";
import { SettingsView } from "../features/settings/SettingsView";
import { UpdateNote } from "../features/update/UpdateNote";
import { SeeingAsBanner } from "./SeeingAsBanner";
import { SupportBanner } from "../features/support/SupportBanner";
import { StartingView } from "./StartingView";
import { Toast } from "./Toast";
import { TurnedOff } from "./TurnedOff";
import { FirstStart } from "../features/firstStart/FirstStart";
import { firstStart } from "../lib/firstStart";
import { can } from "../lib/whoIsIn";

export function AppView({ v }: ViewProps) {
  // A new business answers four short pages before anything else opens (#441).
  if (v.showChrome && firstStart() === "pages" && can("business") && !v.seenBy) {
    return (
      <div
        className={`${v.themeCls} fits-phone`}
        style={{ minHeight: "100vh", display: "flex", flexDirection: "column" }}
      >
        <PracticeCopyBanner />
        <FirstStart me={{ id: v.meId, name: v.meName }} logOut={v.signInOn ? v.goLogin : null} />
        {can("account") ? <AgreeToPapers key={`papers-${v.meId}`} logOut={v.goLogin} /> : null}
        <PasswordAgain />
      </div>
    );
  }
  return (
    <>
      {/* fits-phone: the phone sizes of fields and buttons (theme/phone.css). */}
      <div
        className={`${v.themeCls} fits-phone`}
        style={{ minHeight: "100vh", display: "flex", flexDirection: "column" }}
      >
        {v.isStarting ? null : <PracticeCopyBanner />}
        {v.isStarting ? null : <LookingAroundBanner />}
        {v.showChrome && v.seenBy ? <SeeingAsBanner name={v.meName} role={v.meRole} /> : null}
        {v.showChrome ? <ClosingBanner /> : null}
        {v.showChrome ? <SupportBanner key={`support-${v.meId}`} /> : null}
        {v.showChrome ? <AppHeader v={v} /> : null}
        {v.showChrome ? <UpdateNote canUpdate={can("update")} /> : null}
        {/* BACKEND (Home): signed-in user from session. Highlights = GET /insights/highlights (computed from sales + marketing metrics, see Performance). Rolling calendar = GET /events?from=today&days=14. */}
        {v.showChrome ? <DoubleSaleAlert /> : null}
        {v.showChrome && can("sell_below_lowest") && !v.seenBy ? <BelowLowestBar /> : null}
        {v.isHome ? <HomeView v={v} /> : null}
        {v.isCal ? <CalendarView v={v} /> : null}
        {v.isStarting ? <StartingView /> : null}
        {v.isLogin ? <LoginView v={v} /> : null}
        {v.isNotifs ? <NotificationsView v={v} /> : null}
        {/* =====================================================================
  OPERATIONS HUB (screen 'ops')  ·  company files + mileage log.
  Flowchart: not drawn yet (WIP in the sync log). Linked from Sabo > Operations.
====================================================================== */}
        {v.isTurnedOff ? <TurnedOff openSettings={v.openSettings} openAnyway={v.openAnyway} /> : null}
        {v.isOps && !v.isTurnedOff ? <OperationsView v={v} /> : null}
        {v.isSettings ? <SettingsView v={v} /> : null}
        {/* =====================================================================
  S.A.B.O. AI (screen 'sabo')  ·  Sales, Acquisitions, Bookkeeping, Operations  ·  concept doc "Sabo AI concept"
  Flowchart: no page yet (WIP, see "CARDLOT UI to flowchart sync log").
  RULE: Sabo drafts, a partner decides. Nothing is listed, sent, bought or posted without a click, and every click goes to History.
  Bookkeeping Sabo (payout drop-in, bank line coding) lives in the Bookkeeping hub, not here.
  CHANNELS: eBay is the one selling channel for now (one-stop eBay). Whatnot = groundwork only (tab "Whatnot (later)").
====================================================================== */}
        {v.isSabo && !v.isTurnedOff ? <SaboView v={v} /> : null}
        {/* =====================================================================
  BOOKKEEPING (screen 'bookkeeping')  ·  flowchart pages B0 to B11 in "CARDLOT Future App Blueprint v5.drawio"
  LOOK AND FLOW: plain accounting-software layout on purpose (Jesse is used to Xero's flow):
  Dashboard -> bank account panel -> "Reconcile N items" -> statement line left, match right, OK in the middle. Reports in standard layouts.
  On the real API: each screen in features/bookkeeping/screens loads its own data (features/bookkeeping/api.ts).
  Permission (B0): only the approver posts, reverses and locks; the server enforces it.
====================================================================== */}
        {v.isBooks ? <BookkeepingView v={v} /> : null}
        {v.isPerf ? <PerformanceView v={v} /> : null}
        {v.isInv && !v.isTurnedOff ? <InventoryView v={v} /> : null}
        {v.isEvents && !v.isTurnedOff ? <EventsView v={v} /> : null}
        {v.isStarting ? null : <PaperLinks />}
        {v.toast ? <Toast v={v} /> : null}
        {v.showBulk ? <BulkAddModal v={v} /> : null}
        {v.cardSerial ? <CardBySerial serial={v.cardSerial} onClose={v.closeCardSerial} say={v.saySettings} /> : null}
        <FoundWindows cardId={v.foundCardId} entryId={v.foundEntryId} isApprover={v.canPost} close={v.closeFound} />
        {v.showPurchase ? <NewPurchaseModal v={v} /> : null}
        {v.resellCards?.length ? <SaboSeller only={v.resellCards} useListedPrice onClose={v.closeResell} /> : null}
        {v.showSpreadsheet ? <SpreadsheetModal v={v} /> : null}
        {v.showTrade ? <TradeModal v={v} /> : null}
        {v.showGrading ? <GradingModal v={v} /> : null}
        {v.showSale ? <NewSaleModal v={v} /> : null}
        {v.showWhatnot ? <WhatnotShowModal v={v} /> : null}
        {v.showExpense ? <ExpenseModal v={v} /> : null}
        {v.showPartnerMoney ? <PartnerMoneyModal v={v} /> : null}
        {v.showShowCash ? <ShowCashModal v={v} /> : null}
        {/* Last, so a card opens over the window it was clicked in. */}
        <CardWindow say={v.saySettings} />
        <CardPeek />
        {/* Again for each person who signs in. */}
        {v.showChrome && can("account") && !v.seenBy && !isLookingAround() ? (
          <AgreeToPapers key={`papers-${v.meId}`} logOut={v.goLogin} />
        ) : null}
        <AskForYes />
        <PasswordAgain />
      </div>
    </>
  );
}

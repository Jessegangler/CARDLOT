// Ported from the clickable mockup ("CARDLOT app: rough UI mockup").
// The whole app: theme wrapper, top bar, every screen and the shared modals.
// The view only renders; every value and handler comes from the view model (v).

import type { ViewProps } from "./types";
import { GradingModal } from "../features/inventory/grading/GradingModal";
import { NewPurchaseModal } from "../features/inventory/purchase/NewPurchaseModal";
import { SaboSeller } from "../features/inventory/saboSeller/SaboSeller";
import { NewSaleModal } from "../features/inventory/sale/NewSaleModal";
import { ShowCashModal } from "../features/inventory/showCash/ShowCashModal";
import { TradeModal } from "../features/inventory/trade/TradeModal";
import { WhatnotShowModal } from "../features/inventory/whatnot/WhatnotShowModal";
import { ExpenseModal } from "../features/operations/expense/ExpenseModal";
import { AppHeader } from "./AppHeader";
import { BookkeepingView } from "../features/bookkeeping/BookkeepingView";
import { BulkAddModal } from "../features/inventory/BulkAddModal";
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
import { PlaceholderView } from "./PlaceholderView";
import { PracticeCopyBanner } from "./PracticeCopyBanner";
import { DoubleSaleAlert } from "../features/sabo/DoubleSaleAlert";
import { SaboView } from "../features/sabo/SaboView";
import { SettingsView } from "../features/settings/SettingsView";
import { StartingView } from "./StartingView";
import { Toast } from "./Toast";

export function AppView({ v }: ViewProps) {
  return (
    <>
      <div className={v.themeCls} style={{ minHeight: "100vh", display: "flex", flexDirection: "column" }}>
        {v.isStarting ? null : <PracticeCopyBanner />}
        {v.showChrome ? <AppHeader v={v} /> : null}
        {v.showChrome ? <DoubleSaleAlert /> : null}
        {/* BACKEND (Home): signed-in user from session. Highlights = GET /insights/highlights (computed from sales + marketing metrics, see Performance). Rolling calendar = GET /events?from=today&days=14. */}
        {v.isHome ? <HomeView v={v} /> : null}
        {/* BACKEND (Calendar): table events {id, title, type, start, end, repeat rule, weekdays, ends, notes, reminders[]}. GET /events?month=; POST/PATCH /events. Repeats expanded server-side. Reminders create notifications. */}
        {v.isCal ? <CalendarView v={v} /> : null}
        {/* BACKEND (Login): username per partner + second step code (B11 B). Session sets 'me' and role (Jesse = bookkeeping approver). */}
        {v.isStarting ? <StartingView /> : null}
        {v.isLogin ? <LoginView v={v} /> : null}
        {v.isNotifs ? <NotificationsView v={v} /> : null}
        {v.isOther ? <PlaceholderView v={v} /> : null}
        {/* =====================================================================
  OPERATIONS HUB (screen 'ops')  ·  company files + mileage log. Data and backend notes: opsVals() in the script.
  Flowchart: not drawn yet (WIP in the sync log). Linked from Sabo > Operations.
====================================================================== */}
        {v.isOps ? <OperationsView v={v} /> : null}
        {v.isSettings ? <SettingsView v={v} /> : null}
        {/* =====================================================================
  S.A.B.O. AI (screen 'sabo')  ·  Sales, Acquisitions, Bookkeeping, Operations  ·  concept doc "Sabo AI concept"
  Flowchart: no page yet (WIP, see "CARDLOT UI to flowchart sync log"). Data comes from saboVals() in the script.
  RULE: Sabo drafts, a partner decides. Nothing is listed, sent, bought or posted without a click, and every click goes to History.
  Bookkeeping Sabo (payout drop-in, bank line coding) lives in the Bookkeeping hub, not here.
  CHANNELS: eBay is the one selling channel for now (one-stop eBay). Whatnot = groundwork only (tab "Whatnot (later)").
====================================================================== */}
        {v.isSabo ? <SaboView v={v} /> : null}
        {/* =====================================================================
  BOOKKEEPING (screen 'bookkeeping')  ·  flowchart pages B0 to B11 in "CARDLOT Future App Blueprint v5.drawio"
  LOOK AND FLOW: plain accounting-software layout on purpose (Jesse is used to Xero's flow):
  Dashboard -> bank account panel -> "Reconcile N items" -> statement line left, match right, OK in the middle. Reports in standard layouts.
  On the real API: each screen in features/bookkeeping/screens loads its own data (features/bookkeeping/api.ts).
  Permission (B0): only the approver posts, reverses and locks; the server enforces it.
====================================================================== */}
        {v.isBooks ? <BookkeepingView v={v} /> : null}
        {v.isPerf ? <PerformanceView v={v} /> : null}
        {/* BACKEND (Inventory, flowchart page 7): table cards (serial CL-000000, details, sport, status Hold/Listed/Sold, location, cost = price paid + grading, lot, listed price/date, photos). Status changes write audit_log. */}
        {v.isInv ? <InventoryView v={v} /> : null}
        {v.isEvents ? <EventsView v={v} /> : null}
        {v.toast ? <Toast v={v} /> : null}
        {v.showBulk ? <BulkAddModal v={v} /> : null}
        {v.cardSerial ? <CardBySerial serial={v.cardSerial} onClose={v.closeCardSerial} say={v.saySettings} /> : null}
        <FoundWindows
          cardId={v.foundCardId}
          entryId={v.foundEntryId}
          isApprover={v.role === "approver"}
          close={v.closeFound}
        />
        {/* BACKEND (card details): GET /cards/:serial. Edit (unlock) = PATCH /cards/:serial, writes audit_log; sport picker updates cards.sport. */}
        {v.showPurchase ? <NewPurchaseModal v={v} /> : null}
        {v.resellCards?.length ? <SaboSeller only={v.resellCards} useListedPrice onClose={v.closeResell} /> : null}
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
      </div>
    </>
  );
}

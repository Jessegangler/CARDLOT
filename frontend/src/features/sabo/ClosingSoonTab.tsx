// Closing soon: eBay auctions ending soon at a good price. Waits for eBay; the notes below are the plan for the server.

import { NotConnected } from "../../lib/NotConnected";

/* BACKEND (Closing soon, deal finder). NOTIFY ONLY: Sabo never bids. A partner opens the eBay link and bids by hand.
   Job every 5 minutes.
     1. eBay Browse API item_summary/search: trading card single category, buyingOptions AUCTION, sort endingSoonest, filtered to our watch list
        (players and sets we buy, saved by partners) and to items ending in the next 30 minutes. Uses an app token, no partner login needed.
     2. Card match: title + item specifics (player, year, set, card #, parallel, graded or raw) -> the same card key the price watch uses. Low-confidence matches are skipped, never guessed.
     3. market = same sold-price source as the price check (/api/sabo/price-checks). maxBid = market x (1 − 0.15 fees − 0.30 margin) − $0.75 supplies − shipping we pay.
     4. Deal = current bid + shipping <= maxBid x 0.85 (room to go up) and at least 3 recent sales. Notify everyone once per item, with link and maxBid.
     5. Partner taps "Watching" or "Skip" (saved, so it never alerts again). If we win, the purchase comes in through Bulk add as normal.
   Respect eBay API call limits and terms. No auto-bidding, no sniping tools. */
/* BACKEND (deal alert rules, per partner). Each partner keeps their own rule; everyone can see everyone's.
   rule = { on, min, max (current bid range, $), stages: [{ m: minutes before end, via: 'app' | 'push' | 'off' }], devices (phones with push turned on), qFrom, qTo (quiet hours, local time) }.
   Table deal_alert_rules (user_id, ...). The deal job (every 1 minute while any rule has a 5-minute stage, else every 5) checks each deal against each rule:
     send a stage when: rule.on AND min <= current bid <= max AND minutes left <= stage.m AND that stage was not sent yet for this item+user
     AND it is still a deal (bid + shipping <= maxBid) at that moment. Each stage re-checks, so a deal that ran past range stops alerting.
     Push only to devices this partner turned on, and not in quiet hours (quiet hours turn a push stage into an in-app alert).
     Log every send (user, item, stage, channel, price at send) in alert_log and History.
   PHONE ALERTS = free Web Push, no texting service and no phone numbers:
     - The app is an installable web app (PWA): web app manifest + service worker. The service worker shows the push notification and opens the deal on tap.
     - Server keeps a VAPID key pair (public key goes to the browser). "Turn on phone alerts" asks notification permission, then pushManager.subscribe(...)
       and POSTs the subscription to /me/push-subscriptions. One row per device: push_subscriptions (user_id, endpoint, keys p256dh + auth, device label, created_at, last_ok_at).
     - Send with a Web Push library (for example web-push on Node). A 404/410 reply means that device unsubscribed: delete the row.
     - iPhone/iPad: push only works after the app is added to the Home Screen (Safari share menu, iOS 16.4 or later) and opened from there. Android Chrome and desktop work in the browser.
     - Payload stays small: card title, time left, bid, max bid, deal id. No account or ID numbers.
     - If a partner has no device turned on, "Push to my phone" stages fall back to in-app alerts.
   */

export function ClosingSoonTab() {
  return (
    <div className="sbSec">
      <div className="sbWhat">
        Sabo will look for auctions ending soon that cost less than we would pay, and tell you how high to bid. She
        never bids: you open the auction and bid yourself.
      </div>
      <NotConnected
        what="eBay auctions ending soon will show here."
        connection="eBay Browse API, using CARDLOT's eBay keys"
      />
      <NotConnected
        what="Your own price range, and alerts on your phone, will be set here."
        connection="our own database, and phone push"
      />
    </div>
  );
}

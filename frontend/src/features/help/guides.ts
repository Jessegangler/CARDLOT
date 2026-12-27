// The help guides: one job each, half a page, in the words on the screen. When you rename a button or move a page, look
// for it here too. No names, no issue numbers, and nothing that isn't built.

import { inMenu } from "../../lib/access";
import { can, type Permission } from "../../lib/whoIsIn";
import type { Picture } from "../settings/StepPicture";

export interface GuideStep {
  /** **Words between two stars** are bold: what to click or fill in, exactly as on the screen. */
  text: string;
  picture?: Picture;
}

export interface HelpGuide {
  key: string;
  title: string;
  /** The pages it is the help for, as in their address: "inventory/db". The first is where the job starts. */
  pages: string[];
  /** Without this permission nobody can do the job, so they don't get the guide. */
  needs?: Permission;
  /** Other words people look for it with. */
  alsoFoundBy: string;
  before?: string;
  steps: GuideStep[];
  after?: string;
}

const GUIDES: HelpGuide[] = [
  {
    key: "bring-in-cards",
    title: "Bring in your cards from a spreadsheet",
    pages: ["inventory/db"],
    needs: "import_cards",
    alsoFoundBy: "import excel csv list upload start inventory",
    before: "Use the list you already have, as an Excel (.xlsx) or CSV file. Any columns, in any order. Keep a copy.",
    steps: [
      {
        text: "Open **Inventory › Inventory database** and choose **Bring in a spreadsheet**. Drop your file in the box, or choose **Choose the file**. Nothing is saved yet.",
        picture: {
          page: "Inventory",
          rows: ["+ Add new inventory", "+ Add bulk inventory"],
          button: "Bring in a spreadsheet",
        },
      },
      {
        text: "If the file has more than one sheet, look under **Which sheets to read**. Tick the ones that list cards. Leave out summary sheets that repeat the same cards.",
      },
      {
        text: "Look at **Your columns**. For each one, CARDLOT shows what it thinks it is, and an example. Look closely at what you paid and what you're asking. A column with no place in CARDLOT can be kept with **Keep as an extra field**.",
      },
      {
        text: "Look at your first cards, and at the rows that need a fix. Then compare **Cards** and **Total cost** with your own sheet.",
      },
      {
        text: "Choose **Yep, that looks right**. **See your cards** opens your inventory. If rows were left out, you can download them there.",
      },
    ],
    after:
      "Something wrong after all? Choose **Undo this import**. It is also under **Brought in before**, the next time you open this window.",
  },
  {
    key: "add-a-card",
    title: "Add a card you bought",
    pages: ["inventory/db"],
    needs: "buy",
    alsoFoundBy: "buy purchase new inventory receipt vendor cost lot collection",
    before: "Have the receipt at hand.",
    steps: [
      {
        text: "Open **Inventory › Inventory database** and choose **+ Add new inventory**. Pick **Single cards**, or **Bulk lot** when you paid one price for many cards.",
        picture: {
          page: "Inventory",
          rows: ["+ Add bulk inventory", "Bring in a spreadsheet"],
          button: "+ Add new inventory",
        },
      },
      { text: "Fill in **Vendor**, **Date** and **Payment method**. Boxes with a * are needed." },
      {
        text: "Fill in the card and its **Price paid**. That is what you paid. What you want for it goes in **Listed price**. Another card on the same receipt? Choose **+ Add a card**.",
      },
      {
        text: "Enter **Card total on the receipt**. Shipping and sales tax have boxes of their own. Compare it all with the receipt.",
        picture: {
          page: "Buy cards",
          rows: ["Card total on the receipt", "Shipping paid", "Sales tax paid"],
          button: "Save purchase",
        },
      },
      { text: "Choose **Save purchase**." },
    ],
    after:
      "The card is under **In stock** now. If the message calls the purchase a draft, the approver still has to post it. Don't enter it again.",
  },
  {
    key: "sell-a-card",
    title: "Sell a card straight to a buyer",
    pages: ["inventory/db"],
    needs: "sell",
    alsoFoundBy: "direct message dm invoice paypal venmo zelle payment sale",
    before: "For a deal outside a show and outside a marketplace, such as one you made in a message.",
    steps: [
      {
        text: "Open **Inventory › Inventory database** and choose **Sell to a buyer**.",
        picture: { page: "Inventory", rows: ["Search your cards"], button: "Sell to a buyer" },
      },
      {
        text: "Fill in **Buyer** and **Buyer's state**. Under **Add a card**, search by title, player or serial number, and check that you have the right copy.",
      },
      { text: "Enter the price of each card, and **Shipping charged** if there is any. Choose how the buyer pays." },
      {
        text: "Check the total. Does the buyer want an invoice? Use **Print or save invoice**, or **Copy as text** to paste it in a message.",
      },
      {
        text: "Not paid yet? Choose **Save, waiting for payment**. When the money is there, open the same sale again, check **Paid on**, and choose **Paid: save the sale**.",
        picture: { page: "Sell to a buyer", rows: ["Save, waiting for payment"], button: "Paid: save the sale" },
      },
    ],
    after:
      "The card is under **Sold** now. When the money shows up on your bank statement, match it to this sale. Don't enter a second one.",
  },
  {
    key: "run-a-card-show",
    title: "Run a card show",
    pages: ["events/shows", "events/all"],
    needs: "sell",
    alsoFoundBy: "table cash box event trade buy sell finish count",
    before: "Count what is in the cash box before the first deal.",
    steps: [
      {
        text: "Open **Events** and choose **New event**. Fill in **Name of the show**, **Date** and **Place**, and choose **Create the card show**.",
        picture: { page: "New event", rows: ["Name of the show", "Date", "Place"], button: "Create the card show" },
      },
      {
        text: "Did the cash come out of the bank for this show? Record that first with **Show cash**. Then fill in **Cash in the box now** and choose **Start the show**. Only there to buy? Choose **Just shopping, no cash box**.",
      },
      {
        text: "For each sale, find the cards under **Sell**, enter what the buyer pays for the whole deal, pick how they pay, and choose **Sold**. **Buy** and **Trade** are beside it.",
        picture: { page: "Sell", rows: ["The cards", "What the buyer pays", "Cash, Venmo, PayPal…"], button: "Sold" },
      },
      {
        text: "At the end, look through **Everything so far** for deals that are missing. Then choose **Finish event**, count the cash, and enter what is really there, even if it differs.",
      },
      { text: "Look at **Over or short**, and add the table fee and the drive if they aren't in yet." },
    ],
    after: "Nothing of the show is in your books until someone goes through its bookkeeping and says OK.",
  },
  {
    key: "whatnot-stream",
    title: "Keep track of a Whatnot stream",
    pages: ["events/whatnot"],
    needs: "sell",
    alsoFoundBy: "live auction show bids winning price giveaway",
    before: "Line up the cards in CARDLOT before you go live. The stream itself runs in Whatnot.",
    steps: [
      {
        text: "Open **Events › Whatnot streams** and choose **Plan a show**. Enter its name and date.",
        picture: { page: "Whatnot stream", rows: ["Show"], button: "Plan a show" },
      },
      {
        text: "Search for each card and pick it. Fill in **Listed price** where it is empty. Choose **Save the show**, and go back to **Events › Whatnot streams**.",
      },
      {
        text: "While you're live, check that the card under **Up now** is the one in your hand. Enter the **Winning price** and choose **Sold**. Nobody bid? Choose **No bids**. **Skip** goes past a card.",
        picture: { page: "Up now", rows: ["Winning price", "No bids", "Skip"], button: "Sold" },
      },
      { text: "A mistake? Under **Already shown**, choose **Change** beside the card." },
      {
        text: "Choose **End the stream** and compare the count and the total with Whatnot's. All right? Choose **Save results**. Something to fix first? Choose **Not yet**.",
      },
    ],
    after:
      "The sold cards leave your inventory now. The sales get into your books with Whatnot's payout, so don't enter them as sales to a buyer too.",
  },
  {
    key: "match-the-bank",
    title: "Match your bank statement to your books",
    pages: ["bookkeeping/reconcile", "bookkeeping/bank-accounts"],
    alsoFoundBy: "reconcile bank statement import csv deposit payout match line balance",
    before:
      "This is called reconciling: for each line on your bank statement, you say what it was. When every line has its match, you know that nothing is missing from your books and nothing is in them twice.",
    steps: [
      {
        text: "Is the statement not in yet? Open **Bookkeeping › Accounting › Bank accounts** and choose **Import a bank statement**. Pick the account, then choose **Choose the statement file**.",
        picture: { page: "Bank accounts", rows: ["Manage bank rules"], button: "Import a bank statement" },
      },
      { text: "Open **Bookkeeping › Accounting › Reconcile** and pick the **Bank account**." },
      {
        text: "Take the first line. The bank's side is on the left, your books on the right. Under **Match**, compare the date and the amount. Is the right one ticked? Choose **OK**.",
        picture: {
          page: "Reconcile",
          rows: ["Oct 14 · Deposit · $120.00", "Match: Sale to a buyer · $120.00"],
          button: "OK",
        },
      },
      {
        text: "Is there nothing to match, such as for a bank fee? Under **Create**, pick what kind of cost or income it was. Money that went to another account of yours belongs under **Transfer**.",
      },
      { text: "Not sure? Write it under **Discuss** and choose **Save note**. Leave the line for later." },
    ],
    after:
      "A deposit from a marketplace is often smaller than your sales, because the fees are taken out first. Match it to the payout, not to a single sale. At the end, **Statement balance** and **Balance in CARDLOT** are the same.",
  },
  {
    key: "close-a-month",
    title: "Close a month",
    pages: ["bookkeeping/month"],
    alsoFoundBy: "month end lock checks unlock finish",
    before:
      "Closing locks a finished month, so that nothing in it changes by accident. Do it once the bank statement for its last day is in.",
    steps: [
      { text: "Open **Bookkeeping › Accounting › Month-end close**, and check that it shows the right month." },
      {
        text: "Read **Close checks**. A ✓ is fine. A ✗ has to be fixed first, and the line says what is wrong. A ! is only good to know.",
        picture: {
          page: "Close checks",
          rows: ["✓ The books agree with the bank statement", "✗ No drafts are left in the month"],
          button: "Run the checks again",
        },
      },
      { text: "Fix what is behind each ✗, such as a bank line without a match. Then choose **Run the checks again**." },
      { text: "No ✗ left? The approver chooses **Lock** with the month." },
    ],
    after:
      "Something to correct in a locked month? The approver can unlock it, and has to say why. Before you lock the last month of the year, read the guide for your accountant.",
  },
  {
    key: "log-a-drive",
    title: "Log a drive",
    pages: ["ops/miles"],
    needs: "log_own",
    alsoFoundBy: "mileage miles car trip parking tolls odometer",
    before: "One entry is one direction, so a show and back is two. CARDLOT calls each one a leg.",
    steps: [
      { text: "Open **Operations › Mileage log**. Under **Log a leg (one way)**, check **Date** and **Driver**." },
      {
        text: "Pick what it was under **Trip for**. For a show, fill in **Event** with the same name you used in Events.",
      },
      {
        text: "Fill in **From**, **To** and **Miles** for this direction only. Parking and tolls have boxes of their own.",
      },
      {
        text: "Say in **What it was for** why you drove, such as “Buying cards at the show”. Choose **Save leg**.",
        picture: { page: "Log a leg (one way)", rows: ["From", "To", "Miles", "What it was for"], button: "Save leg" },
      },
      {
        text: "The way back is filled in for you. Check it and choose **Save leg** again, or choose **Clear** if you drove one way.",
      },
    ],
    after: "The drives are in your books once someone chooses **Post to the books** beside the month.",
  },
  {
    key: "add-a-person",
    title: "Add a person to your business",
    pages: ["settings/users"],
    needs: "people",
    alsoFoundBy: "invite user role permission team login partner helper seller accountant employee",
    steps: [
      {
        text: "Open **Settings › Users and roles** and choose **Invite someone**.",
        picture: { page: "Users and roles", rows: ["Everyone with a login"], button: "Invite someone" },
      },
      { text: "Fill in **Their name** and **Their email address**. Check the spelling: the link goes there." },
      {
        text: "Pick **Their role**. It decides what they see and may do. A Seller, for example, sells and runs shows without seeing what cards cost. For your accountant, fill in the last day of their login too.",
      },
      {
        text: "Choose **Send invitation**. If CARDLOT can't send email yet, it shows you the link. Copy it and send it to them yourself, and to nobody else.",
      },
    ],
    after:
      "The link works once, for 7 days. Until they use it, the invitation is on the same page, with **Send again** and **Cancel**. When someone leaves, switch off their login there. What they entered stays.",
  },
  {
    key: "year-end",
    title: "Get the year ready for your accountant",
    pages: ["bookkeeping/year"],
    alsoFoundBy: "tax year end package zip 1099 1099-k download profit split",
    before: "Start before you lock the last month of the year.",
    steps: [
      { text: "Open **Bookkeeping › Tax › Tax time (year end)** and check the **Year**." },
      {
        text: "If you sell on marketplaces, compare **Platform sales for the 1099-Ks** with their own forms. A 1099-K counts sales before fees and refunds, so it is usually higher.",
      },
      {
        text: "Look at how the profit is shared. If the shares are wrong, don't split it, and ask your accountant. If they are right, the approver splits it once, when the whole year is booked.",
      },
      { text: "Close and lock the last month." },
      {
        text: "Come back to **Tax time (year end)** and download the package.",
        picture: {
          page: "Package for the accountant",
          rows: ["One zip with everything in it"],
          button: "Download the package",
        },
      },
    ],
    after:
      "Give the zip to your accountant, with a note on anything you couldn't explain. The first page in it says what each file is.",
  },
];

/** The guides for jobs this person can do here, with the parts of CARDLOT their business uses. */
export const guidesForMe = (): HelpGuide[] =>
  GUIDES.filter(({ pages, needs }) => (!needs || can(needs)) && inMenu(...asPage(pages[0])));

/** The guides for the page in this address (app/pageAddress.ts), such as "#/events/shows/12". */
export function guidesForPage(address: string): HelpGuide[] {
  const page = address.replace(/^#\/?/, "").split("/").slice(0, 2).join("/");
  return guidesForMe().filter((guide) => guide.pages.includes(page));
}

const asPage = (page: string) => page.split("/") as [string, string];

/** Those with every word of the search somewhere in them. */
export function searchGuides(guides: HelpGuide[], search: string): HelpGuide[] {
  return guides.filter((guide) => hasEveryWord(textOf(guide), search));
}

export function hasEveryWord(text: string, search: string): boolean {
  const lower = text.toLowerCase();
  return search
    .toLowerCase()
    .split(/\s+/)
    .every((word) => lower.includes(word));
}

function textOf({ title, alsoFoundBy, before = "", steps, after = "" }: HelpGuide): string {
  return [title, alsoFoundBy, before, ...steps.map((step) => step.text), after].join(" ").replaceAll("**", "");
}

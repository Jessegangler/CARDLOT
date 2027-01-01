// The help guides: one job each, half a page, in the words on the screen. When you rename a button or move a page, look
// for it here too. No names, no issue numbers, and nothing that isn't built.

import { inMenu } from "../../lib/access";
import { uses } from "../../lib/features";
import { firstStart } from "../../lib/firstStart";
import { BOOKS_GUIDES } from "./booksGuides";
import { collectsSalesTax } from "../../lib/salesTax";
import { can, type Permission } from "../../lib/whoIsIn";
import { TEAM_GUIDES } from "./teamGuides";
import type { Picture } from "../settings/StepPicture";
import { SALES_GUIDES } from "./salesGuides";
import { INVENTORY_GUIDES } from "./inventoryGuides";
import { SABO_GUIDES } from "./saboGuides";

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
  /** What else decides whether they get it, such as a shop the business sells on. */
  offered?: () => boolean;
  /** Other words people look for it with. */
  alsoFoundBy: string;
  before?: string;
  steps: GuideStep[];
  after?: string;
}

/** In the order of the list. Those that would make this file too long are in files of their own. */
const GUIDES: HelpGuide[] = [
  {
    key: "getting-started",
    title: "Get started with CARDLOT",
    pages: ["home", "settings/setup"],
    needs: "business",
    // Only a business that started with the list has it (#441).
    offered: () => firstStart() !== "",
    alsoFoundBy: "new first start begin setup set up getting tutorial",
    before: "You don't have to do it all today. Everything you enter is kept, on your other computer too.",
    steps: [
      {
        text: "Want to see it first? Choose **Look around first** for a made-up business. Nothing you do there gets into your own. **Go to my own business**, at the top, leads back.",
      },
      {
        text: "Answer the four short pages: your business, who owns it, what you do, and how you keep track today. **Skip** the last two if you like.",
      },
      {
        text: "On **Home**, look at **Getting set up**. Choose a step to see how long it takes, why it helps and what works without it.",
      },
      {
        text: "Start with your cards: **Bring in a spreadsheet**, or **Add cards** when you have no list yet. That is all you need to start selling.",
      },
      {
        text: "Do the others in any order. A step ticks itself once it is really done. Choose **Do it later** or **Skip** for one that doesn't fit.",
      },
      {
        text: "Is something hidden that you do use? Turn it on under **Settings › My business**, at **What we use**.",
      },
    ],
    after:
      "The list leaves Home when it is done, and stays under **Settings › Getting set up**. You can change every answer later. Only the day your books start can't change any more once that month is locked.",
  },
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
  ...SALES_GUIDES,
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
  ...TEAM_GUIDES,
  ...INVENTORY_GUIDES,
  ...SABO_GUIDES,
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
  {
    key: "send-for-grading",
    title: "Send cards for grading",
    pages: ["inventory/grading"],
    needs: "buy",
    alsoFoundBy: "grader grade slab cert number received back fee",
    steps: [
      {
        text: "Open **Inventory › At grader** and choose **Send cards for grading**.",
        picture: { page: "At grader", rows: ["Cards at the grader"], button: "Send cards for grading" },
      },
      { text: "Pick the cards and the **Grader**. Fill in **Date sent**, and **Expected back** if you know it." },
      {
        text: "Fill in **Fee per card**, **Shipping and insurance** and how you paid. What grading costs is added to what the cards cost you.",
      },
      { text: "Choose **Send to grader**. The cards can't be sold until they are back." },
      {
        text: "When they come back, choose **Mark received** on the same page. Fill in each **grade** and **Cert number**.",
        picture: { page: "At grader", rows: ["Change dates"], button: "Mark received" },
      },
    ],
    after: "The cards that are back are on Hold, so that you can look at the price before you list them.",
  },
  {
    key: "consignment",
    title: "Sell cards for someone else",
    pages: ["inventory/consignment"],
    needs: "buy",
    alsoFoundBy: "consignment consign owner fee percent hand over take in statement pay",
    before:
      "For cards that stay someone else's until they sell. It works the other way round too: **Hand over our cards**.",
    steps: [
      {
        text: "Open **Inventory › Consignment** and choose **Take in someone's cards**.",
        picture: { page: "Consignment", rows: ["Hand over our cards"], button: "Take in someone's cards" },
      },
      { text: "Fill in **Whose cards** they are and how to reach them. Under **We keep**, enter your fee." },
      {
        text: "Add their cards. Is there a price they don't want to go below? Fill in **Lowest price** for that card. Cheap cards can go in as **A pile kept by count**.",
      },
      { text: "Choose **Take in**. From now on you can sell them like any other card." },
      { text: "After you paid them their part, choose **We paid them** and enter it. CARDLOT doesn't send money." },
    ],
    after:
      "Their cards never count as your stock. **Copy statement** makes a message for the owner, with what sold and what is still there.",
  },
  {
    key: "low-value-cards",
    title: "Keep track of low-value cards by count",
    pages: ["inventory/low"],
    needs: "buy",
    alsoFoundBy: "pile bulk commons dollar box binder giveaway count cheap base",
    before:
      "For cards not worth listing one by one. CARDLOT only keeps how many there are, and what they cost together.",
    steps: [
      {
        text: "Open **Inventory › Low-value cards** and choose **Add cards**. Fill in how many and their total cost. A rough count is fine, you can change it later.",
        picture: { page: "Low-value cards", rows: ["Cards left", "Their total cost"], button: "Add cards" },
      },
      {
        text: "Say whether that cost is in your books already. If you entered the purchase before, it is. Then it isn't counted twice.",
      },
      {
        text: "Take cards out by count: **Make a binder to sell**, **Give some away**, or **Lost or thrown away**. Found a good one? Choose **Pull a card out**, and it becomes a card of its own.",
      },
      { text: "Count them now and then, and choose **I counted the pile**. CARDLOT shows the difference." },
    ],
    after: "A mistake? Under **History** on the same page, choose **Undo**.",
  },
  {
    key: "refund",
    title: "Refund a sale, or put a card back",
    pages: ["inventory/returns"],
    needs: "see_books", // to find the sale
    offered: () => can("refund"),
    alsoFoundBy: "return cancel money back damaged came back lost mail write off",
    steps: [
      {
        text: "Open **Inventory › Returns and lost cards**. Under **Find the sale**, type the card, the buyer or the date, and choose **Search**.",
        picture: { page: "Returns and lost cards", rows: ["Find the sale"], button: "Search" },
      },
      { text: "Choose **Refund or cancel** at the sale, and pick **What happened?**" },
      {
        text: "Check what the buyer gets, then choose **Save the refund**. It has no undo button. CARDLOT only records it: send the money yourself.",
      },
      {
        text: "Is the card still on its way? It waits under **Refunded, waiting for the card**. When you have it, choose **Card is back**, and it is in stock again. Otherwise choose **Damaged or never came back**.",
      },
    ],
    after:
      "A card you lost before it was sold? Choose **Write off a lost or damaged card** at the top. One that got lost on its way to the buyer goes under **A card got lost in the mail**.",
  },
  {
    key: "ebay-payout",
    title: "Put an eBay payout in your books",
    pages: ["bookkeeping/payouts"],
    offered: () => uses("ebay"),
    alsoFoundBy: "deposit fees csv file approve sales marketplace",
    before: "A payout is what eBay sends to your bank: your sales, with the fees and refunds taken out.",
    steps: [
      {
        text: "Open **Bookkeeping › Sales › Payouts** and choose **Get payouts from eBay**. Not connected? Download the payout file at eBay, and drop it on Bookkeeping's Dashboard.",
        picture: { page: "All payouts", rows: ["Payout · Deposit"], button: "Get payouts from eBay" },
      },
      { text: "Open the payout. CARDLOT has looked up the card for each sale." },
      {
        text: "Does a line ask for its card? Pick it from the list, or type its serial and choose **Use this serial**.",
      },
      {
        text: "Look at the amounts. If they are right, the approver chooses **Approve: post the sales and cost of goods**.",
      },
    ],
    after: "When the money is on your bank statement, match that line to this payout under **Reconcile**.",
  },
  {
    key: "sales-tax",
    title: "See what sales tax you owe, and record the payment",
    pages: ["bookkeeping/sales-tax"],
    offered: collectsSalesTax,
    alsoFoundBy: "state file filing return pay quarter month",
    before: "CARDLOT adds it up. You file and pay on the state's own website.",
    steps: [
      {
        text: "Open **Bookkeeping › Tax › Sales tax**. Check the **Year**, and pick the month or quarter you file for.",
      },
      { text: "Use **Taxable sales** and **Tax collected** for the state's form." },
      {
        text: "After you paid the state, the approver fills in the day and **Amount paid**, and chooses **Record the payment**.",
        picture: {
          page: "Sales tax",
          rows: ["Owed at the end of the quarter", "Amount paid"],
          button: "Record the payment",
        },
      },
    ],
    after:
      "The rates and how often you file are in **Settings**, under your business. Not sure what your state wants? Ask your accountant.",
  },
  ...BOOKS_GUIDES,
  {
    key: "backups",
    title: "Save a backup, and keep a copy",
    pages: ["settings/backups"],
    needs: "account",
    alsoFoundBy: "copy restore download disk computer broken safe zip",
    before:
      "CARDLOT saves a backup by itself every day while it is running. This is for one more, or for a copy of your own.",
    steps: [
      {
        text: "Open **Settings › Backups** and choose **Save a backup now**.",
        picture: { page: "Backups", rows: ["Everything in one file"], button: "Save a backup now" },
      },
      { text: "Choose **Download** beside the newest one under **Everything in one file**." },
      { text: "Keep that file somewhere private. Whoever has it can read your books and your buyers' details." },
    ],
    after:
      "**Restore a backup**, on the same page, puts everything back to how it was that day. Whatever you entered since is replaced, so CARDLOT saves today first.",
  },
];

/** The guides for jobs this person can do here, with the parts of CARDLOT their business uses. */
export const guidesForMe = (): HelpGuide[] =>
  GUIDES.filter(
    ({ pages, needs, offered }) => (!needs || can(needs)) && (offered?.() ?? true) && inMenu(...asPage(pages[0])),
  );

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

// What changed in CARDLOT, for the people who work with it (#445): in the account menu, under "What's new". Newest day
// first. When you change something they will notice, add a line: what they can do now, in their words. No names from
// the code, no issue numbers, and nothing that isn't merged.

export interface News {
  /** YYYY-MM-DD: the day it was finished. */
  day: string;
  lines: string[];
}

export const NEWS: News[] = [
  {
    day: "2027-01-01",
    lines: [
      "Current listings on Home follows the dates you pick: how many cards you put up for sale in them, and how many of those sold. Open it to see how often eBay's buyers looked at each card. Both boxes at the top can be hidden under Change my Home.",
      "When a refund leaves someone whose cards you sell owing you money, record what they pay back under Inventory, Consignment.",
      "Sell a card on eBay in an auction, or at a fixed price with offers. Start it now or at a time you pick. Your cards say when their auction ends.",
      "List several of the same card in one eBay listing. When one sells somewhere else, CARDLOT lowers the number on eBay.",
      "Tick the cards that are ready and list them all on eBay with one click. And ask what eBay charges before you list.",
      "Sell several cards in one eBay listing: as a lot, or as a list where buyers pick a card and each has its own price.",
      "Connect Whatnot under Settings, Connections: four short steps, and a box for the key. Nothing to restart.",
      "Connect eBay and your bank there too. Each step says what to press, and checks what you paste right away.",
      "When eBay gives a buyer part of the price back, that sale's profit goes down too, also for refunds from before.",
      "Where something isn't connected yet, a button now opens the right guide. Don't use it? Hide it there, for everyone.",
      "See under Connections how far your PayPal, Venmo and Whatnot files reach, where to get the next one and where to drop it.",
      "No bank to connect? Upload its files under Connections instead. After a month without one, the bell reminds you once.",
      "Mileage uses the IRS rate for 2027, 76.5 cents a mile. December's drives stay in the list until they are posted, and you can look at last year and download its log.",
      "Drop any spreadsheet of cards on an empty inventory, not only CARDLOT's own.",
      "Tax time opens on the year that ended, and a year's profit can't be split before the year is over.",
      "Reconcile tells you when a draft for the same amount still waits, so nothing is booked twice.",
      "A refund on a card you sold for someone else shows what comes from its owner and what from your fee, before you save it.",
      "Performance no longer counts some eBay and Whatnot fees twice under Fees, and your purchases show under the vendor you typed.",
      "Deleting an event that repeats asks first, because every day of it goes.",
      "Urgent news can come by email too, such as a card sold twice or a backup that failed. So can one daily summary of what you haven't read. Choose which ones, when, and your quiet hours under Settings, Notification settings. Nothing is sent until CARDLOT's own mailbox is set up.",
    ],
  },
  {
    day: "2026-12-31",
    lines: [
      "A Seller can now ask for a yes to sell below a card's lowest price. Whoever may say yes sees it at the top of every page. Under Settings, Users and roles, you choose yes, asks or no for each person.",
    ],
  },
  {
    day: "2026-12-26",
    lines: [
      "Set a goal for gross profit, profit margin, profit per sale or your fee rate, too.",
      "Adding a card show job for someone else now rings their bell.",
      "Set the goals for a month, quarter or year under Settings, My business, too.",
      "Choose there which roles see each goal.",
      "Give someone the role Manager, Seller, Lister or Helper. What they may not see, such as costs, profit and the bank, stays hidden from them everywhere.",
      "Choose which boxes and figures are on your Home, and their order. The owner can set it for each role.",
      "Home has a board for everyone who works with you, in a color each of you picks under My account.",
      "See what's new in CARDLOT, here.",
      "Press the question mark at the top of any page for a short guide to what you can do there.",
      "Add, rename and hide the folders for company papers, in Settings under My business.",
      "Give your accountant a login that can only look, and that ends by itself on a day you pick.",
      "Type in your sales tax rates by state, and see what each state is owed for each period.",
      "Keep a list of the owners and their shares. When a share changes, say from which day.",
      "Add your own kinds of expenses.",
      "Pick the main color of CARDLOT, in Settings under My business.",
      "Look at a bank statement before you bring it in.",
      "Put your own name and logo on the sign-in page, in Settings under My business.",
      "Bring in every past entry from QuickBooks.",
      "The bell tells you when the connection to Whatnot or YouTube needs you, and what to do.",
      "Write your own text for under every eBay listing, in Settings under My business.",
    ],
  },
  {
    day: "2026-12-25",
    lines: [
      "Sign in with a code from your phone too, so that a stolen password isn't enough.",
      "Invite people by link, and switch off someone who leaves.",
      "Match the listings you already have on eBay to your cards.",
      "Turn off the parts of CARDLOT you don't use, and they are gone from every menu.",
      "Pick the sports and the price groups that fit your shop.",
      "Bookkeeping fits on a phone and a tablet.",
    ],
  },
];

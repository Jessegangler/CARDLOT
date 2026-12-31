// The help guides for the Bookkeeping pages somebody opens less often. guides.ts says how a guide is written.

import type { HelpGuide } from "./guides";

export const BOOKS_GUIDES: HelpGuide[] = [
  {
    key: "books-dashboard",
    title: "See what your books are waiting for",
    pages: ["bookkeeping/home"],
    alsoFoundBy: "bookkeeping dashboard home tasks reconcile payouts drafts cash profit bank balance",
    steps: [
      {
        text: "Open **Bookkeeping**. Its **Dashboard** shows your profit this year, your bank accounts and your sales by channel.",
      },
      {
        text: "Look at **Tasks**. Under **Banking**, **Payouts** and **Journals** is what still needs doing. Choose a line to go there.",
        picture: { page: "Tasks", rows: ["Banking", "Payouts"], button: "Reconcile 3 items" },
      },
      {
        text: "For a task of your own, type it under **Write a task name** and choose **+**. Tick it when it is done.",
      },
      {
        text: "Under **Bank accounts**, compare **Statement** with **In CARDLOT**. A difference can mean that lines are still to be matched.",
      },
      { text: "For the details behind the profit, choose **Go to the Profit and Loss report**." },
    ],
    after: "Posting a draft entry is for the approver.",
  },
  {
    key: "reports",
    title: "Look something up in a report",
    pages: ["bookkeeping/reports", "bookkeeping/sales"],
    alsoFoundBy:
      "profit and loss balance sheet trial balance journal report account transactions pdf excel csv compare",
    before: "Only what is posted is in a report. A draft isn't.",
    steps: [
      {
        text: "Open **Bookkeeping › Reporting › All reports** and pick one. What you made or lost is in **Profit and Loss**. What you own and owe on one day is in **Balance Sheet**.",
        picture: {
          page: "Reports",
          rows: ["Balance Sheet", "Trial Balance", "Account Transactions"],
          button: "Profit and Loss",
        },
      },
      {
        text: "Pick the dates, such as **This month** under **Quick dates**. With **Compare with** you see earlier periods beside it.",
      },
      {
        text: "Does an amount look odd? Click it, and you see each entry behind it. **‹ Back to** the report is at the top.",
      },
      { text: "To keep it or send it, choose **PDF**, **Excel** or **CSV** beside **Export:**." },
    ],
    after:
      "Looking for one amount? Open **Journal Report** and type it in the search box. How much you sold in each place is under **Bookkeeping › Sales › Sales overview**.",
  },
  {
    key: "chart-of-accounts",
    title: "Add or change an account",
    pages: ["bookkeeping/coa"],
    needs: "post",
    alsoFoundBy: "chart of accounts category code bank credit card cash box paypal archive delete rename",
    before:
      "An account is a name your money is sorted under, such as Postage. The chart of accounts is the list of them all. Look first if there is one that fits.",
    steps: [
      { text: "Open **Bookkeeping › Accounting › Chart of accounts**, and search for it." },
      {
        text: "Not there? Choose **+ Add Account**. For a bank account, credit card, cash box or payment app, choose **+ Add Bank Account**.",
        picture: { page: "Chart of accounts", rows: ["+ Add Bank Account", "Print PDF"], button: "+ Add Account" },
      },
      {
        text: "Pick the **Account type**. It decides where the account shows in your reports. Fill in the code and the name, and choose **Save**.",
      },
      { text: "To change one, click its name." },
      {
        text: "Don't use one any more? Tick it and choose **Archive**. What was booked to it stays, and **Restore** under the **Archive** tab brings it back. **Delete** is only for one that was never used.",
      },
    ],
    after:
      "CARDLOT books sales, fees and card costs by itself. **What goes where** shows which account it uses for each. Not sure where something belongs? Ask your accountant.",
  },
  {
    key: "manual-journal",
    title: "Write a journal by hand",
    pages: ["bookkeeping/journals"],
    needs: "post",
    alsoFoundBy: "manual journal entry debit credit adjust correct reverse void accountant",
    before:
      "You seldom need this. Purchases, sales, expenses and payouts get into your books from their own pages. It is for what has no page, such as a correction your accountant asks for.",
    steps: [
      {
        text: "Open **Bookkeeping › Accounting › Manual journals** and choose **New manual journal**.",
        picture: { page: "Manual journals", rows: ["Manual journal entries"], button: "New manual journal" },
      },
      { text: "Fill in **Journal title**, so that you still know next year what it was for, and the **Date**." },
      {
        text: "Fill in a line for each account, with the amount under **Debit** or **Credit**. Need more lines? Choose **Add a line**.",
      },
      {
        text: "The two sides have to come to the same total. While they don't, **Out by** says how much is missing.",
      },
      { text: "Choose **Post** to put it in your books, or **Save as draft** to finish it later." },
    ],
    after:
      "A mistake? Open the journal in the list. **Edit** changes it, and **Void** takes it out of your books. **Reverse** books the opposite on a day you pick. The original always stays on file.",
  },
  {
    key: "bank-rules",
    title: "Let CARDLOT suggest what a bank line is",
    pages: ["bookkeeping/bank-rules"],
    needs: "post",
    alsoFoundBy: "bank rule remember automatic code statement line repeat",
    before: "For lines that come back each month, such as postage or a subscription.",
    steps: [
      {
        text: "Open **Bookkeeping › Accounting › Bank rules** and choose **New rule**.",
        picture: { page: "Bank rules", rows: ["When the line contains", "Suggest"], button: "New rule" },
      },
      { text: "Type a part of the text that is the same on your bank statement each time, such as USPS." },
      { text: "Choose the account it belongs to, and **Save**." },
    ],
    after:
      "**Reconcile** now fills in that account for lines with that text. Nothing is booked until you choose **OK** there. You can also make a rule while you reconcile: type the text under **Remember**.",
  },
  {
    key: "bring-in-books",
    title: "Bring your books in from another program",
    pages: ["bookkeeping/imports"],
    needs: "post",
    alsoFoundBy: "import quickbooks xero wave trial balance starting balances past history export start your books",
    before:
      "Open it from the menu under your business name in Bookkeeping: **Imports and exports**. Do it once. Nothing from before your first day may be in CARDLOT's books yet, or it would count twice.",
    steps: [
      {
        text: "Under **Start your books**, choose **Add CARDLOT's accounts** if it asks for them. Pick your program at **Where are your books now?** Then pick your **First day in CARDLOT**. The first day of a month is easiest.",
        picture: {
          page: "Start your books",
          rows: ["Where are your books now?", "First day in CARDLOT"],
          button: "Start my books with this",
        },
      },
      {
        text: "The page says which file to export from your program, and for which day. Pick that file under **The file**. Nothing is saved yet.",
      },
      {
        text: "Look at each line under **Goes to**. Where CARDLOT isn't sure, pick the account yourself. Compare the totals with your old program.",
      },
      { text: "Choose **Start my books with this**." },
      {
        text: "No books yet? Pick **I have no books yet** instead, and type what the business had and owed on the day before.",
      },
    ],
    after:
      "Something wrong? **Undo and start again** is in the same place, as long as that month isn't locked. Do you want every past entry instead of only the balances? Pick the Xero or QuickBooks journal report under **Import a file**. Don't do both.",
  },
];

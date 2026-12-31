// The help guides for Operations, Sabo and Settings. guides.ts says how a guide is written.

import { uses } from "../../lib/features";
import type { HelpGuide } from "./guides";

export const TEAM_GUIDES: HelpGuide[] = [
  {
    key: "company-papers",
    title: "Keep a company paper, and hear when it runs out",
    pages: ["ops/docs"],
    needs: "documents",
    alsoFoundBy: "documents license permit insurance upload folder expire renew version file pdf",
    steps: [
      {
        text: "Open **Operations › Documents** and choose **+ Upload a document**. Pick the **Folder** and the **File**.",
        picture: { page: "Documents", rows: ["All folders"], button: "+ Upload a document" },
      },
      {
        text: "Does it run out, such as a license? Tick **This expires**. Fill in the **Expiration date** and **How often it renews**. CARDLOT rings the bell in time.",
      },
      { text: "Choose **Upload**. To find it later, type a part of its name under **Search**." },
      {
        text: "When you have the new paper, choose **Renew** beside the old one, pick the file and check the new date. The old one stays under **Earlier versions**.",
      },
    ],
    after:
      "A deleted paper isn't gone: open **Deleted** and choose **Restore**. What a renewal costs isn't booked by itself. **Reconcile** suggests it when the payment is on your bank statement.",
  },
  {
    key: "workers",
    title: "Keep track of who works for you, and what you paid them",
    pages: ["ops/workers"],
    needs: "keep_books",
    alsoFoundBy: "worker employee contractor payroll pay run 1099-nec w-9 commission helper",
    before:
      "CARDLOT pays nobody and works out no payroll. Here you write down what was paid, so that your books are right.",
    steps: [
      {
        text: "Open **Operations › Workers** and choose **+ New worker**. Fill in the **Name**, and pick contractor or employee under **They are**. Choose **Save**.",
        picture: { page: "Workers", rows: ["Nobody is on the list yet."], button: "+ New worker" },
      },
      {
        text: "Paid a contractor? Choose **Log a payment** beside their name. Fill in the **Date**, the **Amount** and how you paid, and choose **Save the payment**.",
      },
      {
        text: "Paid your employees? Under **Pay runs**, choose **+ New pay run**, and copy the amounts from your payroll company's report.",
      },
      {
        text: "Does it say **Pay back** beside a name? They paid something or drove for the business themselves. Choose it once you have paid them.",
      },
    ],
    after:
      "A payment or pay run may wait as a draft until the approver posts it. The page also says which contractors need a 1099-NEC for the year. CARDLOT doesn't send that form: the list is in the year-end package for your accountant.",
  },
  {
    key: "what-we-track",
    title: "Choose what Home tracks for your team",
    pages: ["ops/track"],
    alsoFoundBy: "what we track this week keeping up achievements goals feeds",
    steps: [
      {
        text: 'Open **Operations › What we track**. Under **"This week" on Home**, tick the areas to show and set **Days back**. Choose **Save**, if it is there for you.',
        picture: { page: '"This week" on Home', rows: ["Days back"], button: "Save" },
      },
      {
        text: "If you use to-dos, **Who's keeping up** shows who did theirs early, on time, late or not at all this month.",
      },
      {
        text: "**Open What Sabo watches** changes Sabo's box. **Set goals**, if it is there for you, opens the business's targets.",
      },
      {
        text: "To add one under **Achievements**, give it a name, say how many, pick the step and the period, and choose **Add**. You may need permission for this.",
      },
    ],
    after: "An achievement counts each person's own steps. Everyone hears it in the bell when someone gets there.",
  },
  {
    key: "who-did-what",
    title: "Find out who changed something, and when",
    pages: ["ops/history", "notifs/history"],
    alsoFoundBy: "history log audit changed deleted who when",
    steps: [
      { text: "Open **Operations › History**. The newest is at the top." },
      {
        text: "Type a card's serial number, a name or a word under **Search**. Or pick a person beside **Who**, or a part of CARDLOT beside **Area**.",
      },
      { text: "Is it further back? Choose **Show older** at the bottom." },
    ],
    after: "Nobody can change or delete what is in History, not even the approver.",
  },
  {
    key: "sabo",
    title: "Let Sabo point out what needs you",
    pages: ["sabo/home", "sabo/watches"],
    alsoFoundBy: "sabo suggestions suggested watch bell look now assistant",
    before:
      "Sabo is CARDLOT's helper. Sabo looks through your cards and books, and says what may need you, such as a card without a price.",
    steps: [
      {
        text: "Open **Sabo**. What was found is under **Suggested**. Choose **Open** beside a line to go to it.",
        picture: { page: "Suggested", rows: ["Look now", "Choose what Sabo watches"], button: "Open" },
      },
      { text: "Not today? Choose **Not now**, and that line stays away for 7 days." },
      {
        text: "Choose **Choose what Sabo watches** to switch a line on or off, or to change its number, such as after how many days. Tick **Bell** to hear about it under the bell too.",
      },
    ],
    after:
      "The switches count for everyone in the business. Which ones you can change depends on what you may do in CARDLOT.",
  },
  {
    key: "buy-check",
    title: "Check a price before you buy a card",
    pages: ["sabo/buy"],
    needs: "buy",
    alsoFoundBy: "buy check offer pass worth too much table show negotiate",
    before:
      "It goes by what you sold the same card for yourself in the last 180 days. Without such a sale it gives no advice.",
    steps: [
      { text: "Open **Sabo › Buy check**." },
      {
        text: "Type the card under **Card**, with at least the year and the player. Type their price under **They ask**.",
        picture: { page: "Buy check", rows: ["Card", "They ask"], button: "Check" },
      },
      { text: "Choose **Check**. The answer says to buy, to pass, or what to offer instead, and why." },
    ],
    after: "It saves nothing. Did you buy the card? Add it under **Inventory › Inventory database**.",
  },
  {
    key: "match-ebay-listings",
    title: "Match the listings you already have on eBay",
    pages: ["sabo/ops"],
    needs: "list_on_ebay",
    offered: () => uses("ebay"),
    alsoFoundBy: "match link existing listings ebay already listed connect card",
    before:
      "For cards you listed before you had CARDLOT. After this, a sale on eBay takes the right card out of your inventory. Bring your cards in and connect eBay first.",
    steps: [
      {
        text: "Open **Sabo › Operations**. Under **Match your eBay listings**, choose **Look at my eBay listings**. Nothing changes on eBay.",
        picture: { page: "Match your eBay listings", rows: ["Matched"], button: "Look at my eBay listings" },
      },
      { text: "Under **Not sure: pick the card**, pick the right card for each listing." },
      {
        text: "Look at **On eBay, but not in CARDLOT**. Is the card in your inventory under another title? Pick it. If you don't want to match a listing, choose **Skip**.",
      },
      { text: "Save your matches with the button below the lists." },
    ],
    after:
      "**Wrong card?** beside a matched listing lets you undo it. After you list or add more cards, choose **Look again**.",
  },
  {
    key: "business-details",
    title: "Change your business's details, and hide what you don't use",
    pages: ["settings/business"],
    needs: "business",
    alsoFoundBy: "logo name address owner share color sport turn off feature fees expense kinds jobs folders",
    steps: [
      {
        text: "Open **Settings › My business**. At the top are the name, address and phone number for your invoices and reports. Change them and choose **Save**.",
      },
      {
        text: "Under **Owners**, say who owns the business and for what share. The profit is split by it. When the shares change, say from which day.",
      },
      {
        text: "Go to **What we use** and turn off what you don't do, such as **Grading**. Its pages are gone from the menus for everyone. Nothing is deleted, and turning it on brings it back.",
      },
      {
        text: "Further down are the lists you pick from elsewhere, such as **Usual fees**, **Your own places to sell** and the kinds of expense.",
      },
    ],
    after:
      "Each part has a save button of its own. A change counts from now on: what is in your books already stays as it is.",
  },
  {
    key: "connections",
    title: "Connect eBay, your bank or another service",
    pages: ["settings/connections"],
    needs: "connect",
    alsoFoundBy: "connect ebay bank whatnot youtube link key account broken fix disconnect",
    before: "You don't have to connect anything. CARDLOT works without it, and you type or import more yourself.",
    steps: [
      {
        text: "Open **Settings › Connections**. The list at the top says what is connected, and what needs you.",
        picture: { page: "Connections", rows: ["eBay", "Whatnot", "YouTube"], button: "Connect your bank" },
      },
      {
        text: "Choose the connect button beside the one you want, and follow it step by step. You can stop at any step and go on later.",
      },
      { text: "Does one say **Needs you**? Read the line beside it, and choose the button there to fix it." },
    ],
    after:
      "Never send a key or a password to anyone, also not to us. You only type it on this page or on the service's own site.",
  },
  {
    key: "what-the-bell-tells",
    title: "Choose what the bell tells you",
    pages: ["settings/notifications", "notifs/inbox"],
    alsoFoundBy: "notifications notices alerts turn off mute bell",
    steps: [
      { text: "Open **Settings › Notification settings**." },
      {
        text: "Switch off what you don't want to hear about. It is saved at once, and only for you.",
      },
    ],
    after:
      "Some kinds are always on, because the books need someone to act on them. Switch a kind on again, and its earlier notices are back too.",
  },
  {
    key: "safer-sign-in",
    title: "Change your password, or make your sign-in safer",
    pages: ["settings/account"],
    alsoFoundBy: "password second step authenticator code phone recovery email forgot stolen sign out",
    steps: [
      {
        text: "Open **Settings › Account and password**. For a new password, type the one you have and the new one twice, and choose **Change password**. A few words in a row is easy to remember.",
      },
      {
        text: "Check **Your email address** there. If you forget your password, the link for a new one goes to it.",
      },
      {
        text: "Under **Second step at sign-in**, choose **Set it up**. Signing in then takes a code from your phone too, so a stolen password alone opens nothing.",
        picture: { page: "Account and password", rows: ["Second step at sign-in"], button: "Set it up" },
      },
      {
        text: "Keep the recovery codes somewhere safe, not on that phone. Each one lets you in once if the phone is gone.",
      },
    ],
    after: "Lost a phone or a laptop? Choose **Sign out everywhere else** on the same page, and change your password.",
  },
  {
    key: "what-someone-may-do",
    title: "Change what someone may see and do",
    pages: ["settings/users"],
    needs: "people",
    alsoFoundBy: "role permission fine-tune switch off login leaves left hide cost profit",
    steps: [
      { text: "Open **Settings › Users and roles**. What each role may do is below the list." },
      {
        text: "Pick another role beside their name. It counts from their next click.",
      },
      {
        text: "Does no role fit? Choose **Fine-tune** beside their name, and tick exactly what they may do. For a job more people have, make a role under **Your own roles**.",
        picture: { page: "Users and roles", rows: ["See as", "Switch off"], button: "Fine-tune" },
      },
      {
        text: "Does someone leave? Choose **Switch off**. They can't sign in any more, and what they entered stays.",
      },
    ],
    after: "**See as** shows you CARDLOT the way they see it, if it is there beside their name.",
  },
];

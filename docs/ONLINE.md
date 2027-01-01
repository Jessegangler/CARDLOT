# Putting CARDLOT online

One small server runs CARDLOT and holds its database, files and backups. People open it in a browser at its own web
address and sign in ([#81](https://github.com/Jessegangler/CARDLOT/issues/81)). `scripts/server/` has everything the
server needs. **One server can hold several businesses.** Each is a CARDLOT of its own, with its own folder, database,
files, backups and background jobs. A small front desk stands before them: people sign in there, and it passes each
request on to the business they are in.

**Not ready for real data yet.** Still to come: a try on a real server.

## Set it up

1. **Get a server** with **Ubuntu 26.04**, 1 GB of memory or more, and sign in to it with an SSH key, not a password. A
   person does this: it needs an account and a card. What it costs is in #81. Turn on the host's own daily backups.
2. **Point the web address at it:** at the company you bought the name from, add an `A` record with the server's IP
   address. Without it there is no HTTPS certificate.
3. **Get the code and run the setup,** on the server, as root:

   ```
   apt-get update && apt-get install -y git
   git clone https://github.com/Jessegangler/CARDLOT.git /opt/cardlot
   bash /opt/cardlot/scripts/server/setup.sh cards.example.com America/New_York
   ```

Put in your own web address and time zone. CARDLOT takes "today" from the time zone. Did it stop halfway? Solve what it
says and run it again: it leaves data and settings that are there alone.

4. **Make the first business:** `cardlot-desk add "<Business name>" <owner's email> <owner's username> --name "<Owner's
Name>"`. It takes a few seconds and prints a link with which the owner gets in. It works once, for 7 days. If it stops halfway, nothing of it
   stays.
5. **Right after, open the link and sign in** with that email address, with an authenticator app at hand. CARDLOT asks an
   owner to set it up at once, and until then the password alone is enough for anyone who has it.

## Who signs in where

Everyone has **one login for the whole server:** their email address, a password and an authenticator app. Someone who
works at several businesses, such as an accountant, picks one after signing in, and changes with **Switch business** in
the menu under their picture. What they may do is set in each business apart, and so is switching them off.

The front desk works out the business from the sign-in and never from what the browser sends. A business hears who asks,
but never gets the password or the sign-in itself, so it can't act as someone at another business. For the same reason
an owner can't give out a new password for someone else: see "A forgotten password".

## The businesses on it

**From the browser:** `cardlot-desk may-make-businesses <email>` lets someone add businesses with **Switch business › Add
a business**. They need the second step for it.

`cardlot-desk list` shows them with their numbers. Commands for one business start with its number, such as
`cardlot-manage 1 backup`; below, that is 1.

**To move a CARDLOT from a PC to the server:** press "Save a backup now" in **Settings › Backups** there and download
the ZIP. Make the business on the server, sign in, and drop the ZIP on **Restore**. CARDLOT checks the file, and shows
how many cards and journal entries it holds before and after. Sign in again as you did, and compare the trial balance on
both. You then have the login from the PC with your username, or else its first approver's. For everyone else who had a
login there: `cardlot-desk let-in 1 <their username> <their email>` prints a link that gives them that login. An address
alone never lets anyone in. On the server, connect eBay and the bank again.

## Invite the others

**Settings › Users and roles › Invite someone.** They get a link that works once, for 7 days, and pick their own username
and password. Someone who has a login on this server already joins with that one. Until email is set up (see below), CARDLOT shows you the link to send yourself. Make a second approver
early: without one, nobody can help when the only approver can't get in.

After putting a backup back, look at that page again: someone you switched off since the backup is on again there. They
can't get in with it until you make them a link with `cardlot-desk let-in`.

## A forgotten password

`cardlot-desk password-link <email>` prints a link to pick a new password. It works once, for an hour. Give it
only to that person.

To let people ask for the link themselves, get an account at a mail service that speaks SMTP and add its details to the
settings below: `CARDLOT_MAIL_HOST`, `CARDLOT_MAIL_USERNAME`, `CARDLOT_MAIL_PASSWORD` and `CARDLOT_MAIL_FROM`. Check
that `CARDLOT_ADDRESS` is your web address there too: the link starts with it. Until this is set, no email is sent. From then on a changed email address counts once its owner opens the link that is sent there.

With the same settings, CARDLOT emails people about urgent news, such as a card sold twice, and once a day about what they haven't read. Each person confirms their
address and chooses what they get under Settings › Notifications.

## Questions from Help

Add `CARDLOT_HELP_EMAIL`, the mailbox you read, next to the mail service above. Help then has "Ask us", and an idea or a
question comes there by email, with the page, the version and which request failed last. Nothing from the books is in
it. Answer with Reply. The mail doesn't say which login or business it came from, and anybody's address can be typed as
the one to answer. One person can send 5 an hour and one business 50 a day, because the same mail service sends the
links for a forgotten password. `CARDLOT_HELP_ANSWER_TIME`, such as `2 business days`, makes Help say "We answer within
2 business days". Set it only once you know you can keep it.

## A lost phone

Signing in takes a code from an authenticator app too, for owners and anyone who sees the bank. A recovery code gets
someone in without the phone. Someone who lost both needs `cardlot-desk second-step-off <email>`: make sure it is
really them, because the password alone then works until they set up the app again.

The key that reads the apps' secrets is `/var/lib/cardlot-desk/second-step.key`, and it is in no backup on purpose. When
the front desk moves to another server without it, everyone needs two recovery codes: one to sign in, and one to set up the app again under
**Settings › Account › Move to a new phone**.

## The key for the eBay and bank sign-ins

It is `/var/lib/cardlot-key/1/sign-ins.key`, outside the data folder and in no backup of CARDLOT's on purpose. After a
restore on another server, connect eBay and the bank again. If someone may have seen the key, run
`cardlot-manage 1 new-sign-in-key` and then `systemctl restart cardlot@1`: nobody has to connect anything again.

## eBay and the banks

All businesses use CARDLOT's own keys at eBay and Plaid, in the settings below, and each connects its own accounts with
them. A business never sees the keys. **Never put eBay data of two sellers together,** not even to compare them.

**At eBay, once:** on [developer.ebay.com](https://developer.ebay.com/my/auth), under **User Tokens › Get a Token from
eBay via Your Application**, fill in `https://<your web address>/ebay-connected` for both "Your auth accepted URL" and
"Your auth declined URL". People then come back to CARDLOT by themselves after they sign in at eBay.

**Notices about closed eBay accounts:** set up the [receiver](../receiver/README.md) once for the whole server.
`cardlot-desk ebay-notices` shows what to paste at eBay. The front desk picks the notices up and hands them to every
business. The receiver deletes one only after they all looked, so don't leave a business closed.

**Limits:** eBay counts the calls of all businesses together. Each can always make its fair share of half the day's
calls, and the other half is for whoever needs more. When eBay tells one to slow down, they all do.

**A business that breaks eBay's rules** puts everyone's connection at risk. `cardlot-desk ebay-off 1` stops its eBay
calls at once, and `cardlot-desk ebay-on 1` allows them again. The others notice nothing. Its listings stay on eBay, but
CARDLOT can't end them any more, so tell its owner.

**A business that leaves:** `cardlot-manage 1 disconnect-all` ends its bank connections, which cost money until then, and
forgets its eBay sign-in. Its books stay.

**An owner can close the account** under **Settings › Backups › Close the account**, with their password. That cuts the
same connections at once. For 30 days everyone there can still look and download, but change nothing, and an owner can
keep the account. Then the front desk deletes the business with its backups, and the logins of who works nowhere else on
this server. `cardlot-desk list` shows the day. What stays is its number and when it was closed and deleted, in the
front desk's `audit_log`. The front desk's own backups have the logins for 14 more days. Do you make copies of the whole
server, such as the host's daily backups? Then its data stays in those until they are replaced.

## Update it

`cardlot-update`, as root. A new version goes to one business first, then to three more, then to everyone. **Make your
own business the first on the server,** so that you are the one who tries it. The steps:

1. Run `cardlot-update`. It shows what changed and asks once. It builds the version while everyone works on, saves a
   checked backup of the first business, and opens that one with it.
2. Work with it for a day or so. Then run `cardlot-update` again for the next three, and once more for the rest. The
   front desk comes last, and then CARDLOT is closed for a moment for everyone.

A business is closed for less than a minute, but not during a show or an import, please.

- **If it doesn't open** at one business, that one gets its version and books from before at once, and the others go on.
  `cardlot-update` says which. It gets the next version again. At the very first one, nobody else gets it.
- **A mistake that shows later:** `cardlot-update --go-back 1` gives business 1 its version and books from before.
  Anything entered since is then gone. Usually it is better to fix it, and `cardlot-update --newest` gives that version
  to the first business instead of going on with this one.
- **Cut off halfway?** Run it again. A business whose books were just going back stays closed until then.

Next to `/opt/cardlot`, which only holds the code to make versions from, `/opt/cardlot-versions` has the versions that
run. An older one is deleted once nobody needs it.

## Put a backup back

**Settings › Backups › Restore**, from any browser, for the approver only. It saves today first. CARDLOT then closes and
opens again by itself. Who gets in doesn't change with it. Doesn't CARDLOT open at all? On the server: `systemctl stop
cardlot@1`, `cardlot-manage 1 restore <file>`, `systemctl start cardlot@1`. The backups are in
`/var/lib/cardlot/1/backups`. Other businesses notice nothing.

## A copy away from the server

The backups on the server go when the server goes. So `cardlot-offsite` sends them to another company, locked with a
password before they leave. It makes a new backup of every business for it, **four times a day: a lost server costs at
most about six hours of work.** The copy keeps 14 days and 12 month ends, as the server does.

**To set it up,** once:

1. Get storage at **another company than the server's**, with an S3 address. A person does this: it needs an account. Make
   a key there that only opens this one storage space.
2. Make a long password, and keep it with the storage key in a password manager that two people can open. **Without it
   nobody can read the copy, also not you.**
3. On the server, as root, make `/etc/cardlot/offsite.env`, readable for root only (`chmod 600`):

   ```
   RESTIC_REPOSITORY=s3:https://<address of the storage>/<its name>
   RESTIC_PASSWORD=<the long password>
   AWS_ACCESS_KEY_ID=<the storage key>
   AWS_SECRET_ACCESS_KEY=<the storage key's secret>
   ```

4. `cardlot-offsite copy`, and then `cardlot-offsite test`.

Once a month it brings one business back by itself, another one each time, in a scratch folder: it opens the books and
counts the cards, entries and photos. `cardlot-offsite status` says when the copy and the test last worked, what is
wrong, and how many seconds bringing that business back took.

**A business whose account is closed leaves the copy too:** the first copy after it is deleted takes it out of all the
older ones, with the old lists of logins.

## A lost server

1. Get a new server and do steps 1 to 3 of "Set it up". Don't make a business. Point the web address at it.
2. Do you have a copy of `second-step.key` (see "A lost phone")? Put it in `/var/lib/cardlot-desk`. Without it everyone
   needs two of their recovery codes.
3. Make `/etc/cardlot/offsite.env` as above, with the same values.
4. `cardlot-offsite bring-back`. It brings every business back with its books, photos and logins, and opens them.
   It names each one that didn't come back. That one stays closed: do this step again when the cause is gone, and it
   brings only who is missing. The same when it was cut off halfway.
5. Each owner connects eBay and the bank again, and checks the cards on hold: they may have sold since the copy.

Count on an hour for the new server, and a few minutes for each business. The web address may take longer to move.

## Watching it

- `cardlot-desk health` shows for each business: its version, when it was last used and backed up, which connections are
  broken, how far its set-up is, and the errors and slow pages of the last 7 days. **Never what it sells or earns.** An
  error is a kind and a place in the code. Its own words can hold a buyer's name, so they stay in the server's journal.
- **Looking inside a business** takes its owner's yes: Settings › Users › "Let CARDLOT support in for 24 hours". Then
  whoever has `cardlot-desk may-help <email>` signs in with their own login and second step, and picks that business.
  They see its pages and change nothing. Everyone there sees a line on every page while it lasts, and it is in their
  History. `may-help-no-more` stops it for that person.
- [The watcher](../watcher/README.md) runs at another company. It sends a message when CARDLOT is down or something is
  wrong, and has the public status page.

## Our own access

For whoever keeps the server running. **Do these before a real business is on it.**

- **A key and a code to sign in to the server.** Set it up while you are signed in, and keep that window open until a
  second one gets in:
  1. `apt-get install -y libpam-google-authenticator`, then `google-authenticator` as the user you sign in with. Scan
     the code with an authenticator app, and keep the emergency codes.
  2. In `/etc/pam.d/sshd`, put `auth required pam_google_authenticator.so` in place of the line `@include common-auth`.
  3. Put this in `/etc/ssh/sshd_config.d/00-cardlot.conf`, and do `sshd -t && systemctl restart ssh`:

     ```
     PasswordAuthentication no
     KbdInteractiveAuthentication yes
     AuthenticationMethods publickey,keyboard-interactive
     ```

- **The same second step everywhere else that opens CARDLOT:** the server's host, the web address, GitHub, Cloudflare,
  eBay, Plaid, the storage for the copy and the mailbox that all of these send a new password to.
- **Every key in one password manager** that two people can open, and nowhere else but on the server: the settings in
  `/etc/cardlot`, and `second-step.key`. Never in a chat, an email or the repo. When someone stops helping, change what
  they knew, and do `cardlot-desk may-help-no-more <email>`.
- **Encrypted disks:** pick a host that says so, or turn it on when you make the server. The copy at the other company
  is always locked before it goes.
- **Only made-up data** in tests, in the practice copy and on a server to try things on. Never a copy of a real business.
- **Packages from outside** are checked for known holes every Monday (`.github/workflows/packages.yml`). What it finds
  becomes an issue.
- **A security problem** can be reported by anyone, at the bottom of every page. What to do after a break-in, and whom to
  tell by when, is in the folder for the lawyer.

## What is where

| What                                                                                                 | Where                                                                                                                                             |
| ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Database, uploads and the daily backups of business 1                                                | `/var/lib/cardlot/1`                                                                                                                              |
| Its own key for the eBay and bank sign-ins, and the keys typed on the Connections page               | `/var/lib/cardlot-key/1`                                                                                                                          |
| The front desk's list of businesses and logins, with a copy of each of the last 14 days in `backups` | `/var/lib/cardlot-desk`                                                                                                                           |
| Settings and keys, for every business. Never in the repo or a chat                                   | `/etc/cardlot/settings.env`, then `systemctl restart cardlot`                                                                                     |
| The versions that run, and `business/1`, a link to the one of business 1. CARDLOT can't change them  | `/opt/cardlot-versions`                                                                                                                           |
| What went wrong                                                                                      | `journalctl -u cardlot@1 -n 50` for business 1, `journalctl -u cardlot -n 50` for the front desk, `journalctl -u caddy -n 50` for the web address |
| Commands for business 1, such as `backup`                                                            | `cardlot-manage 1 <command>`                                                                                                                      |
| Whether the copy away from the server works                                                          | `cardlot-offsite status`, `journalctl -u cardlot-offsite -n 50`                                                                                   |
| Close or open business 1                                                                             | `systemctl stop cardlot@1`, `systemctl start cardlot@1`. Without the number: all of them                                                          |

## What keeps it safe

- `CARDLOT_ONLINE=on`: CARDLOT refuses to start with sign-in switched off.
- Only Caddy is on the internet, always with HTTPS. The front desk listens only inside the server, and only it can reach
  a business.
- A business can write in its own data folder and the folder of its keys, and nowhere else. The folders, programs and
  sockets of the others aren't there for it, not even to see (`cardlot@.service`).
- Each business has its own limit on memory and shares the processor evenly, so a huge import in one doesn't stop the
  others.
- The front desk can open, close and make businesses, but not read their folders.
- Caddy passes on each visitor's own address. The limit on wrong passwords counts per address, so another web server or
  service in front of it has to do the same, or everybody shares one limit.

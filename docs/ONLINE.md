# Putting CARDLOT online

One small server runs CARDLOT and holds its database, files and backups. People open it in a browser at its own web
address and sign in ([#81](https://github.com/Jessegangler/CARDLOT/issues/81)). `scripts/server/` has everything the
server needs. One server is one business.

**Not ready for real data yet.** Still to come: a try on a real server, a second copy of the backups away from the
server, and the rest of the user accounts (#438).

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

   Put in your own web address and time zone. CARDLOT takes "today" from the time zone. Did it stop halfway? Solve what
   it says and run it again: it leaves data and settings that are there alone.
4. **Make the first login:** `cardlot-manage add-user <username> approver --name "<Name>"`. It asks for the password.
5. **Right after, open the web address and sign in** with an authenticator app at hand. CARDLOT asks an owner to set it up at
   once, and until then the password alone is enough for anyone who has it.

## Invite the others

**Settings › Users and roles › Invite someone.** They get a link that works once, for 7 days, and pick their own username
and password. Until email is set up (see below), CARDLOT shows you the link to send yourself. Make a second approver
early: without one, nobody can help when the only approver can't get in.

After putting a backup back, look at that page again: someone you switched off since the backup is on again.

## A forgotten password

`cardlot-manage password-link <username>` prints a link to pick a new password. It works once, for an hour. Give it only
to that person.

To let people ask for the link themselves, get an account at a mail service that speaks SMTP and add its details to the
settings below: `CARDLOT_MAIL_HOST`, `CARDLOT_MAIL_USERNAME`, `CARDLOT_MAIL_PASSWORD` and `CARDLOT_MAIL_FROM`. Check that
`CARDLOT_ADDRESS` is your web address there too: the link starts with it. Everyone then fills in their own email address
in **Settings › Account**. Until this is set, no email is sent.

## A lost phone

Signing in takes a code from an authenticator app too, for owners and anyone who sees the bank. A recovery code gets
someone in without the phone. Someone who lost both needs `cardlot-manage second-step-off <username>`: make sure it is
really them, because the password alone then works until they set up the app again.

The key that reads the apps' secrets is `/var/lib/cardlot/second-step.key`, and it is in no backup on purpose. After a
restore on another server everyone needs two recovery codes: one to sign in, and one to set up the app again under
**Settings › Account › Move to a new phone**.

## The key for the eBay and bank sign-ins

It is `/var/lib/cardlot-key/sign-ins.key`, outside the data folder and in no backup of CARDLOT's on purpose. After a
restore on another server, connect eBay and the bank again. If someone may have seen the key, run
`cardlot-manage new-sign-in-key` and then `systemctl restart cardlot`: nobody has to connect anything again.

## Update it

`cardlot-update`, as root. It shows what changed and asks once, saves a checked backup, closes CARDLOT, updates it and
opens it again. If anything fails, the version from before comes back, with its books. Was it cut off halfway? Run it
again: it keeps the new version if that had opened, and goes back if not. CARDLOT stays closed while it is half done.
People can't use CARDLOT for those minutes, so not during a show or an import.

## Put a backup back

**Settings › Backups › Restore**, from any browser, for the approver only. It saves today first. CARDLOT then closes and
opens again by itself, and everyone signs in again. Doesn't CARDLOT open at all? On the server: `systemctl stop cardlot`,
`cardlot-manage restore <file>`, `systemctl start cardlot`. The backups are in `/var/lib/cardlot/backups`.

## What is where

| What | Where |
| --- | --- |
| Database, uploads and the daily backups | `/var/lib/cardlot` |
| CARDLOT's own key for the eBay and bank sign-ins, and the keys typed on the Connections page | `/var/lib/cardlot-key` |
| Settings and keys. Never in the repo or a chat | `/etc/cardlot/settings.env`, then `systemctl restart cardlot` |
| The code. CARDLOT can't change it | `/opt/cardlot` |
| What went wrong | `journalctl -u cardlot -n 50` for CARDLOT, `journalctl -u caddy -n 50` for the web address |
| Commands, such as `backup` and `add-user` | `cardlot-manage <command>` |

## What keeps it safe

- `CARDLOT_ONLINE=on`: CARDLOT refuses to start with sign-in switched off.
- Only Caddy is on the internet, always with HTTPS. CARDLOT itself listens only inside the server, as a user that can
  write in its data folder and the folder of its keys, and nowhere else.
- Caddy passes on each visitor's own address. The limit on wrong passwords counts per address, so another web server or
  service in front of it has to do the same, or everybody shares one limit.

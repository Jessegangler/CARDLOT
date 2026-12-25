# Putting CARDLOT online

One small server runs CARDLOT and holds its database, files and backups. People open it in a browser at its own web
address and sign in ([#81](https://github.com/Jessegangler/CARDLOT/issues/81)). `scripts/server/` has everything the
server needs. One server is one business.

**Not ready for real data yet.** Still to come: the Update and Restore buttons for a server (they only work on a Windows
PC today), a second copy of the backups away from the server, and the rest of the user accounts (#438).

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
5. Open the web address and sign in.

## What is where

| What | Where |
| --- | --- |
| Database, uploads and the daily backups | `/var/lib/cardlot` |
| Settings and keys. Never in the repo or a chat | `/etc/cardlot/settings.env`, then `systemctl restart cardlot` |
| Keys typed on the Connections page. No backup has them | `/var/lib/cardlot-keys` |
| The code. CARDLOT can't change it | `/opt/cardlot` |
| What went wrong | `journalctl -u cardlot -n 50` for CARDLOT, `journalctl -u caddy -n 50` for the web address |
| Commands, such as `backup` and `add-user` | `cardlot-manage <command>` |

## What keeps it safe

- `CARDLOT_ONLINE=on`: CARDLOT refuses to start with sign-in switched off.
- Only Caddy is on the internet, always with HTTPS. CARDLOT itself listens only inside the server, as a user that can
  write in its data folder and the one for its keys, and nowhere else.
- Caddy passes on each visitor's own address. The limit on wrong passwords counts per address, so another web server or
  service in front of it has to do the same, or everybody shares one limit.

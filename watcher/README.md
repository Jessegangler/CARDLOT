# The watcher

Asks CARDLOT every five minutes whether everything works, sends us a message when it doesn't, and shows a public status
page (issue #445). It is a small Cloudflare Worker, so at another company than CARDLOT's server: it still works when
that is down. There is one for all of CARDLOT. A business that uses CARDLOT sees only the status page.

**Nothing is switched on yet.** It has been tried only with stand-ins (`npm test`, nothing to install, Node 22.13+).

| What                                                                                                                      | When a message goes out                                                    |
| ------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| CARDLOT doesn't answer                                                                                                    | In the same round, so within 6 minutes. Again each hour, and when it works |
| One business doesn't answer                                                                                               | The second round in a row, because an update closes it for a minute        |
| Errors, no backup for 2 days, a full disk, a certificate that ends, or no copy of the backups at the other company (#445) | The same. Again each day, and when it is solved                            |

It gets no names and no error's own words: only the number of a business and which kind of problem
(`backend/cardlot/front_desk/watching.py`). `cardlot-desk health` on the server tells the rest. The status page says only
whether CARDLOT works, and when it was down in the last 90 days.

## Switching it on (once)

A free Cloudflare account is enough. The same one as for [the receiver](../receiver/README.md) will do.

1. Pick where the messages go. The watcher posts plain text to one address, the way [ntfy](https://docs.ntfy.sh) takes
   it: a free app for your phone. Install it on the phone of everyone who keeps CARDLOT running, and subscribe to a topic
   with a long random name, because whoever knows the name can read it. Make an ntfy account and an access token too:
   without one, ntfy counts the watcher together with other programs at Cloudflare, and may refuse it.
2. Make a password: `python -c "import secrets; print(secrets.token_urlsafe(32))"`. Put it in
   `/etc/cardlot/settings.env` on the server as `CARDLOT_WATCH_PASSWORD`, and do `systemctl restart cardlot`.
3. In this folder:

   ```
   npm install
   npx wrangler login
   npx wrangler d1 create cardlot-watcher       # put the database_id it prints in wrangler.jsonc, and don't commit it
   npm run deploy                               # prints the address of the status page
   npx wrangler secret put CARDLOT_ADDRESS      # https://<your web address>
   npx wrangler secret put WATCH_PASSWORD       # from step 2
   npx wrangler secret put ALERT_URL            # https://ntfy.sh/<the topic>
   npx wrangler secret put ALERT_TOKEN          # from step 1
   ```

4. Try it: `systemctl stop cardlot` on the server. The message comes within 6 minutes, and the status page says it too.
   Then `systemctl start cardlot`.

If the watcher itself stops, no message comes. The status page then says that it can't tell, so look at it now and then.

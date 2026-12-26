# Receiver for eBay's account deletion notices

eBay tells every app when someone closes their eBay account, and only at a public https address. CARDLOT runs on a PC
that has none. This small Cloudflare Worker is always online: it keeps each notice until CARDLOT picks it up, and then
deletes it (issue #462). There is one for all of CARDLOT. A business that uses CARDLOT never sees it.

It holds no eBay key and no business data, and it logs nothing. CARDLOT checks each notice and does the deleting:
[docs/EBAY_CLOSED_ACCOUNTS.md](../docs/EBAY_CLOSED_ACCOUNTS.md).

| Address                                     | Who                        | What                                          |
| ------------------------------------------- | -------------------------- | --------------------------------------------- |
| `GET /ebay-closed-accounts?challenge_code=` | eBay                       | Proves that the address is ours               |
| `POST /ebay-closed-accounts`                | eBay                       | Keeps a notice, exactly as it came            |
| `GET /pick-up?after=0`                      | CARDLOT, with the password | The oldest 200 notices numbered above `after` |
| `POST /picked-up` `{"ids": [1, 2]}`         | CARDLOT, with the password | Deletes them                                  |

`npm test` runs the tests, with nothing to install (Node 22.13+).

## Switching it on (once)

A free Cloudflare account is enough: it allows 100,000 requests a day, and eBay says to expect up to 1,500 notices. These
steps are for whoever keeps CARDLOT's own keys. The guide on the Connections page (#440) can be made from them.

1. Make a free account on [dash.cloudflare.com](https://dash.cloudflare.com/sign-up).
2. Make a long password. It is new, and isn't your eBay password:

   ```
   python -c "import secrets; print(secrets.token_urlsafe(32))"
   ```

3. Put the receiver online. In this folder:

   ```
   npm install
   npx wrangler login
   npx wrangler d1 create cardlot-ebay-notices     # put the database_id it prints in wrangler.jsonc
   npm run deploy                                  # prints the address, https://cardlot-ebay-notices.….workers.dev
   npx wrangler secret put PICK_UP_PASSWORD        # paste the password from step 2
   ```

   Don't commit your `database_id`. Without the command line, Cloudflare's
   [deploy button](https://developers.cloudflare.com/workers/platform/deploy-buttons/) can do step 3 in the browser: the
   files are ready for it, but it hasn't been tried yet.

4. Start CARDLOT with `EBAY_NOTICES_URL` (the address from step 3) and `EBAY_NOTICES_PASSWORD` (the password) set, next
   to its eBay keys. Keep them out of the repo and out of chats.
   On a server, put them in `/etc/cardlot/settings.env`, and use `cardlot-desk ebay-notices` in step 5
   ([docs/ONLINE.md](../docs/ONLINE.md)).
5. With the same two settings, run `python -m cardlot.manage ebay-notices` in `backend`. It shows the address and the
   verification token for eBay. The Connections page gets Copy buttons for them (#440), from
   `GET /api/connections/ebay-notices`.
6. On [developer.ebay.com](https://developer.ebay.com/my/keys), under Application Keys, open **Notifications** next to the
   Production App ID and pick **Marketplace Account Deletion**. Fill in an email address for warnings, then paste the
   address and the token, and save. eBay checks the address at once. Then press **Send Test Notification**.
   **Don't apply for the exemption:** it is only for apps that keep no eBay data.

**Changing the password** changes the verification token too, so do steps 3 (only the last line), 4, 5 and 6 again.

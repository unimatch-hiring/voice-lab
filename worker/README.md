# voice-lab Worker

## Removing an admin

`DELETE /admin/people/<email>` with an admin session. The answer lists the ids of the live
interview keys that person minted (`keys`) and leaves them working, since revoking a key cuts
the interview running on it. Add `?keys=revoke` to revoke them in the same call. The key list
on the admin page shows who minted each key.

## Admin list empty: putting the first admin back

The admin page has no shared password. Admins are KV entries `admin:<email>` → Slack user ID,
and the Worker refuses to remove the last one. The list can still end up empty if someone
deletes entries by hand in the Cloudflare dashboard. Then nobody can sign in, and an admin has
to be written into KV directly.

**Who can do it:** anyone with access to the Cloudflare account that holds the
`voice-lab-token-minter` Worker, with permission to edit Workers KV. Either `wrangler login`
as that person, or `CLOUDFLARE_API_TOKEN` set to a token with *Workers KV Storage: Edit*.

**Command**, from this directory (`worker/`), after `npm ci`:

```sh
./node_modules/.bin/wrangler kv key put --binding KEYS --remote "admin:you@unimatch.ai" "U0123456789"
```

The email in lower case. The value is the person's Slack member ID (Slack profile → ⋯ → Copy
member ID), starting with `U` or `W`. `--remote` is required: without it wrangler writes to a
local store on your machine, and the deployed Worker never sees it.

**Check it:**

```sh
./node_modules/.bin/wrangler kv key get --binding KEYS --remote "admin:you@unimatch.ai"
```

prints the Slack ID. Then open https://unimatch-hiring.github.io/voice-lab/?admin, ask for a code,
and sign in. KV can take up to a minute to show a new entry everywhere; if no code arrives, wait
and ask again. Once in, add yourself again and then the other admins with `POST /admin/people`
(`{"email": "...", "slack": "U..."}`, admin session in `x-admin-session`): the Slack IDs that
security alerts go to are kept apart from KV and learn of a person only through that call.

# Check a server release

The private `duckbot` package includes one server release. The package stays unpublished.
Use `node duckbot.cjs deploy` from the unpacked package to test the command.
Help lists `deploy` because it can check the release without the Bridge.

The command checks the release in memory before it asks for Cloudflare access.
A missing public key or a failed check stops the command before any network request.
After a good check, the command shows the version and `signature is good`.
The command writes no files before confirmation.

## Check a Cloudflare account

1. Open an interactive terminal. Run `node duckbot.cjs deploy` in the unpacked package.
2. After the signature check, [create a User API token](https://developers.cloudflare.com/fundamentals/api/get-started/create-token/).
3. Select the target account. Set an expiration time within 24 hours.
4. Select Read for Account Settings. Select Edit for Workers Scripts, D1, Workers KV Storage, Workers R2 Storage and Vectorize.
5. Enter the token at the hidden prompt. Never include it in a command.
6. If the token gives access to multiple accounts, select the account number. Check the name and ID.
7. If the command lists installations, select the installation number.
8. Review the proposed address, resources, data destinations and [billing page](https://dash.cloudflare.com/billing).
9. Press Enter for No. Revoke the token after the check.

The command keeps the token in memory. Before confirmation, it sends only GET requests to `https://api.cloudflare.com/client/v4/`.
It rejects redirects. It does not use a saved Cloudflare login.
The [token check](https://developers.cloudflare.com/api/user/tokens/methods/verify/) must show an active token and an expiration time.
A pipe or a CI job stops before the token prompt.

The command shows Read access. It cannot verify permission to create resources or the exact account limits.
It shows the visible counts and the default limits for the Free and Paid plans.
The command reads numbered pages. It stops for a continuation cursor, inconsistent totals or an incomplete list.
The check covers only resources visible to the token in the selected jurisdiction.
Check the limits for [Workers](https://developers.cloudflare.com/workers/platform/limits/), [D1](https://developers.cloudflare.com/d1/platform/limits/),
[KV](https://developers.cloudflare.com/kv/platform/limits/), [R2](https://developers.cloudflare.com/r2/platform/limits/),
[Vectorize](https://developers.cloudflare.com/vectorize/platform/limits/) and [Durable Objects](https://developers.cloudflare.com/durable-objects/platform/limits/).
The check stops if the proposed resources exceed the default Paid limit.
A missing Read permission also stops the check. This includes Vectorize.
The Worker controls access to all five Durable Object classes. The API lists their namespaces together.

The Worker has one KV namespace. Its title starts with the Worker name and `-kv`.
The terminal controls the colors and font. The command uses plain text in both themes.
Only `y` starts the installation. The installer makes no subscription changes.
Enable R2 first. Check the billing page for charges above the free limits.
Revoke the token in Cloudflare after success, cancellation or failure.
The process releases its token reference. It cannot revoke the token or erase all copies from process memory.

## Installation records on Linux and macOS

The check reads `~/.duckbot-installations/<installation ID>.json`. The installer creates a record after confirmation.
One record selects that installation. With several records, select a number. The command reuses the selected name.
The selected Cloudflare account ID must match the record.

Without a record, the check proposes a random name.
A visible resource named `duckbot` or starting with `duckbot-` stops this preview.
Names cannot prove ownership. The check cannot detect resources in another account or outside token access.
For an existing server, use the original computer or restore the record from a trusted backup.
Do not create a record from a resource name.

The User must own the directory (mode `0700`) and each file (mode `0600`). Links are invalid.
Keep only record files in this directory. Restore damaged files from backup.
If a `.pending` file remains, first make sure all installer commands have stopped.
Move the pending file outside the directory. Check the last saved record against Cloudflare before you continue.
Never use a pending file as proof of ownership.

Use `deploy --resume` with the same package to continue an installation. Use `deploy --new` for a second server.
Create a record only after confirmation. Save each completed step before the next change.
Use the returned record for the next step. A stale record cannot replace a newer record.
The module flushes an exclusive pending file and renames it over the previous file.

Format 1 stores the installation ID, account ID, resource IDs, release manifest digest, migration version and completed steps.
It accepts no Secret fields. The resource steps use the Worker tag, D1 UUID, KV ID and five Durable Object namespace IDs.
For R2 and Vectorize, the check compares the expected name and creation time. These lists give no immutable ID.
A missing identity, a changed identity or an unrecorded target stops the check.
The migrations step stores the migration version.

## Continue an installation

The installer records a random 128-bit value before each creation.
The D1 name, KV title, R2 name and Vectorize name each end with a different value.
The Worker gets an `install-` tag with its value in the first upload.
The same upload creates the five SQLite namespaces and sets all Worker Secrets.
Each namespace must belong to that Worker and match its class.
After a lost response, the installer checks the recorded value before it saves the remote identity.
Later checks require the saved identity. A missing Secret stops the installation.
Use one trusted computer. Do not rename, delete or replace resources during installation.
A person with account access can copy a visible name or tag. These checks cannot detect every deliberate replacement.

D1 imports the schema and migration journal together. The installer checks the journal after a lost response.
An interrupted upload can leave unused assets. A new upload session requests only missing assets.
The installer sets one hourly schedule and enables the workers.dev address.
The last check allows 45 seconds. If DNS or HTTPS is unavailable, wait a few minutes before you continue.

### Owner setup interface for M10-3

Only installer Workers have `OWNER_SETUP=pending`. They refuse all requests except GET on `/api/health`.
That route can check a callback origin through Better Auth and accept a WebSocket upgrade without a session.
The installer prints a 160-bit setup code once. The QR code contains only the HTTPS origin.
The owner page and registration changes belong to M10-3. The link cannot open that page yet.

D1 table `owner_setup` has one row with `id=1`. Store only the SHA-256 hex digest of the exact code in `code_hash`.
The page must submit the code in a request body. Never put it in a URL or log.
M10-3 must check the digest and change the row in one transaction with owner creation.
Require `used_at IS NULL`, `expires_at > unixepoch()` and `attempts_left > 0`.
Subtract one attempt on each wrong code. Set `used_at` on success. Use Unix seconds for both times.
The initial limit is five attempts in 15 minutes. Never reopen registration when setup ends.

## Owner installation test

1. Use a separate test account with an active workers.dev address, R2 and unused free allowances.
2. Check [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/) and [Vectorize pricing](https://developers.cloudflare.com/vectorize/platform/pricing/).
3. Stop if a subscription or any charge of USD 1 or more per service is necessary.
4. Unpack the signed artifact. Use Node.js 26 on Linux or macOS. Follow the account steps above.
5. Enter `y`. Press Ctrl-C during the Server step. Revoke the token. Check the record and the Cloudflare dashboard.
6. Run `node duckbot.cjs deploy --resume` with a new token. Verify one Worker and one of each store.
7. Revoke the token. Check the QR address and the health response. Expect HTTP 403 for sign-in and `/setup`.
8. Delete only this test Worker and its five namespaces. Check that the schedule and address disappear.
9. Delete the matching Vectorize index, KV namespace and D1 database. Empty and delete the matching R2 bucket.
10. Verify removal in the dashboard. Remove only the matching local record. Check billing again.

Expected additional cost is USD 0 within free allowances. Send no Model requests. Use no real User data.

## Owner steps

1. Read each change to the workflow and the release code before you merge it.
2. Create the GitHub environment `server-release` in `AdamAbd/duckbot`.
3. Permit only the `main` branch. Add yourself as the required reviewer. Leave `Prevent self-review` off while the repository has one owner. Otherwise nobody can approve the job.
4. Open a private directory outside the repository on a trusted computer.
5. Run these commands once with OpenSSL 3 and the GitHub CLI.

```sh
umask 077
openssl genpkey -algorithm ED25519 -out release.pem
openssl pkey -in release.pem -pubout -out release-public.pem
gh secret set DUCKBOT_RELEASE_KEY --repo AdamAbd/duckbot --env server-release < release.pem
```

6. Keep `release.pem` in secure offline storage. Never commit it.
7. Replace `null` in `packages/cli/release-key.cjs` with the contents of `release-public.pem` between backticks. Review and merge this change.
8. Select **Actions → Check server release → Run workflow** on `main`.
9. Enter a version such as `1.2.3`. Check the commit before you approve the job.
10. Download the `duckbot` artifact. Keep the npm package private.

## Release contents

The manual job builds the production Worker and client with `vp run web#build`.
It uses the repository lockfile, Bun 1.5.0 and Node.js 26.
The build uses `https://duckbot.invalid` for the required public URL.
The installer must set the real origin before deployment.
Only the signing step gets the build Secret. A key mismatch stops the job.

The package pins the Ed25519 public key, release version and SHA-256 digest of the manifest.
The manifest lists each regular file in `apps/web/.cloudflare/output/v1` and `packages/db/migrations/d1` in path order.
Each record contains the relative path, byte count and SHA-256 digest.
The archive contains a four-byte big-endian manifest size, a 64-byte signature, the UTF-8 JSON manifest and the file bytes.
The signature covers the exact manifest bytes. The archive has no link or directory records.
The command rejects extra data and unsafe paths.
It limits the archive to 128 MiB, the manifest to 1 MiB and the file count to 10,000.

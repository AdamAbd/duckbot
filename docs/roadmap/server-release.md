# Check a server release

The private `duckbot` package includes one server release. The package stays unpublished.
Use `node duckbot.cjs deploy` from the unpacked package to test the command.
Help lists `deploy` because it can check the release without the Bridge.

The command checks the release in memory before it asks for Cloudflare access.
A missing public key or a failed check stops the command before any network request.
After a good check, the command shows the version and `signature is good`.
The command writes no files.

## Check a Cloudflare account

1. Open an interactive terminal. Run `node duckbot.cjs deploy` in the unpacked package.
2. After the signature check, [create a User API token](https://developers.cloudflare.com/fundamentals/api/get-started/create-token/).
3. Select the target account. Set an expiration time within 24 hours.
4. Select Read for Account Settings, Workers Scripts, D1, Workers KV Storage, Workers R2 Storage and Vectorize.
5. Enter the token at the hidden prompt. Never include it in a command.
6. If the token gives access to multiple accounts, select the account number. Check the name and ID.
7. Review the proposed address, resources, data destinations and [billing page](https://dash.cloudflare.com/billing).
8. Press Enter for No. Revoke the token after the check.

The command keeps the token in memory. It sends only GET requests to `https://api.cloudflare.com/client/v4/`.
It rejects redirects. It does not use a saved Cloudflare login.
The [token check](https://developers.cloudflare.com/api/user/tokens/methods/verify/) must show an active token and an expiration time.
A pipe or a CI job stops before the token prompt.

The command shows Read access. It cannot verify permission to create resources or the exact account limits.
It shows the visible counts and the default limits for the Free and Paid plans.
A page or a region can contain only part of the account data.
Check the limits for [Workers](https://developers.cloudflare.com/workers/platform/limits/), [D1](https://developers.cloudflare.com/d1/platform/limits/),
[KV](https://developers.cloudflare.com/kv/platform/limits/), [R2](https://developers.cloudflare.com/r2/platform/limits/),
[Vectorize](https://developers.cloudflare.com/vectorize/platform/limits/) and [Durable Objects](https://developers.cloudflare.com/durable-objects/platform/limits/).
The check stops if the proposed resources exceed the default Paid limit.
A missing Read permission also stops the check. This includes Vectorize.
The Worker controls access to all five Durable Object classes. The API lists their namespaces together.

Each check proposes a new installation name. The Worker has one KV namespace.
The terminal controls the colors and font. The command uses plain text in both themes.
No answer changes the account. Even `y` shows `Installation is not available yet.` and exits with status 1.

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

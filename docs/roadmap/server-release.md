# Check a server release

The private `duckbot` package includes one server release. The package stays unpublished.
Use `node duckbot.cjs deploy` from the unpacked package to test the command.
Help lists `deploy` because it can check the release without the Bridge.

The command checks the release in memory before it uses any file.
It makes no network request. It writes no file.
A missing public key stops every check.
After a good check, the command shows the version and `signature is good`.
It then shows `Installation is not available yet.` and exits with status 1.
The terminal controls the colors and font. Account checks and installation come later.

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

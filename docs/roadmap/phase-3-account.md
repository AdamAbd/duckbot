# Phase 3 proposal: Account, Devices, and User Data

[Account settings flowchart in Figma](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2253-180807) · Code check 24 December 2026

**Status:** The owner approved the layout and the four new functions on 24 December 2026. The layout is in the Figma library and in lanes 09.01, 09.04, and 09.08 to 09.12. The password reset and `Keep account` are in lanes 01.05 to 01.07. The milestones are still a proposal. No Development Plan board exists yet. Six parts of M41 and three parts of M42 are in the code. #217: the short list, `Ways to sign in`, and `Agents with access`. #221: `Change password` and `Confirm it's you`. #218: the password reset by email. #226: `Where you're logged in`. #266: a password reset ends the access of Coding Agents. #222: `Name and picture`. #227: `Download your data`. #231: the stop of the account at `Delete account`. #236: `Keep account`. The server removes account data after seven days (#239).

**Goal:** The User sees who can enter the account, and can take the data or remove it.

## Milestone summary

| Item | Result for the User | Depends on |
|---|---|---|
| M41 | The User adds a picture, changes the password, and logs out other devices. | None |
| M42 | The User downloads all data and deletes the account. | M41 for `Confirm it's you`. The backup in [M11](./phase-3.md) can use the same export code |

## Settings layout

Settings → Account is one short list. The name, the email, and the picture are at the top. Each row opens its own page or dialog.

| Row | Content |
|---|---|
| Pencil on the picture | `Name and picture` |
| `Ways to sign in` | Google, email and password, and GitHub. The menu of a linked method has `Unlink`. Email and password also has `Change password` |
| `Where you're logged in` | This device first, then the other devices with `Log out` and `Log out all` |
| `Agents with access` | Coding Agents that use the MCP Control Plane. This list moves here from Apps |
| `Download your data` | One ZIP file |
| `Delete account` | Two steps |
| `Log out` | This device only |

- **Warning:** If the account has only one sign-in method, a notice is at the top. It offers a second method.
- **Last method:** The User cannot unlink the last sign-in method.
- **Loading:** Only the values wait. The rows stay in place.
- **Not loaded:** The page offers `Try again`. `Log out` always works.
- **One-time results:** A Toast shows them, for example a failed log out or a different GitHub email.

## Current behavior

| Area | Today |
|---|---|
| Name | The User can change it. |
| Picture | The User adds, replaces, or removes a PNG, JPEG, or WebP picture of 5 MB or less in `Name and picture`. Without a picture, the app shows initials. |
| Account page | A short list. A row shows only when its function exists. `Delete account` shows, but it is off until M42. |
| Sign-in methods | `Ways to sign in` links and unlinks. The server keeps one method that works. Mobile and Desktop open the web app to link (`Link on web`). With one method, a notice offers a second one. |
| Password | The User can set the first password on the web, with a verified email. `Change password` works on web, Desktop, and mobile. `Forgot password?` sends a reset link, if the server has an email sender. |
| Confirm it's you | The User confirms if the sign-in is more than one day old. This applies to a change of the sign-in methods or of the password, a log out of other devices, and a data download. |
| Devices | `Where you're logged in` shows this device first, then the other devices with the name, the app, and the last use. Each other device has `Log out`, and `Log out all` ends all of them. |
| Agents with access | In Settings → Account. A removed agent loses its access at once and gets no new token. |
| Email for Bots | A section in `Account` with the addresses, the allowed senders, and `Add sender`. It moves to the `Email` tab ([M47](./phase-3-email.md)). |
| Data download | `Download your data` prepares one ZIP file in the background. The User can close the dialog or select `Stop`. One Toast and one Desk item tell when it is ready. The link works for 7 days. Desktop and mobile open the web app for the download. |
| Account deletion | The button is off. No API exists. |

## Decisions

The owner made these decisions on 24 December 2026.

| ID | Question | Decision |
|---|---|---|
| OD-17.1 | When does Duck Bot delete the data? | After 7 days. The User can sign in during this time and select `Keep account` |
| OD-17.2 | How does a User return after a lost password? | With a reset link by email |
| OD-10.11 | Where do the Bot addresses and allowed senders go? | In their own tab, `Email`. On 25 December 2026, this replaced the first decision, a row in `Account`. [M47](./phase-3-email.md) has the work |

The owner made these decisions on 28 December 2026 ([#217](https://github.com/AdamAbd/duckbot/issues/217)).

| Question | Decision |
|---|---|
| Where does the browser go after `Deny`? | Back to the agent, with the standard OAuth error `access_denied` |
| When does the `Access denied` page show? | Only when the agent has no safe address, thus no address that it registered |
| What is the label of a link action in the mobile app? | `Link on web`. The Desktop uses the same label |

No open decision is left in this document.

## Sign-in methods and access of Coding Agents on the server

The server makes each decision. The page only shows the answer. This is the behavior of Better Auth 1.7.30 and of Duck Bot (#217).

**Link a method**

- Better Auth reads the session from the database. The session can be old. Duck Bot needs a sign-in from the last day (#221).
- Better Auth keeps the User and the session in the state of the sign-in, and examines the session again when the provider answers.
- A provider with a different email, without a verified email, or with an account that a different User linked does not link. Duck Bot does not turn on `allowDifferentEmails` and has no trusted provider.
- An unlink is not a block. If the User signs in later with an unlinked provider that has the same verified email, Better Auth can link it again.

**Unlink a method**

- Better Auth needs a sign-in from the last day. If the session is older, it answers 403 and the page shows `Confirm it's you`.
- Better Auth counts the methods and then deletes one, in two steps. Two requests at the same time can thus delete both. Duck Bot deletes the method in [one D1 statement](../../apps/web/src/server/sign-in-methods.ts) that also examines the other methods.
- Only a method that works counts: a password, or a provider that the server has.

**Access of a Coding Agent**

- The consent is the source of truth. `/mcp` examines it for each request, and refuses an access token from before the consent.
- Better Auth does not examine the consent when an agent uses an authorization code or a refresh token. `Remove` thus deletes the consent, the tokens, and the codes that are not used yet, in [one transaction](../../apps/web/src/server/agent-access.ts). A check of each new token stops a request that ran at the same time. Duck Bot gives only tokens for `/mcp`: without the parameter `resource`, the agent gets the error `invalid_target`.
- Better Auth saves the consent before it examines the client and its address. If `Allow` fails, Duck Bot puts the earlier consent back, so a link that failed gives no access.
- `Deny` keeps an access that the User gave to the same agent before. `Remove` ends it.

## Password and `Confirm it's you` on the server

This is the behavior of Better Auth 1.7.30 and of Duck Bot (#221).

**The check**

- A sensitive action needs a sign-in from the last day. [One check](../../apps/web/src/server/recent-sign-in.ts) decides, and it uses `session.createdAt`, as Better Auth does.
- A Duck Bot route uses `withRecentUser` in place of `withUser`. A route of Better Auth is in the list `SENSITIVE_AUTH_PATHS`. The later parts of M41 and M42 must use the same check.
- With an old sign-in, the answer is 403 with the reason `confirm_sign_in`. The client then opens `Confirm it's you`, and it runs the action again after the confirmation ([`useConfirmIdentity`](../../packages/features/src/screens/settings/confirm-identity.tsx)).
- Protected now: change the password, set the first password, link a method, unlink a method, and log out other devices.
- Better Auth examines only `/unlink-account` and `/list-sessions`. Its routes to change a password, to link a method, and to end sessions accept an old sign-in.
- Some routes of Better Auth answer 404, because Duck Bot does not use them and they skip its rules:
  - `/change-password` and `/verify-password`
  - `/list-sessions`, `/revoke-session`, `/revoke-sessions`, and `/revoke-other-sessions`
  - `/get-access-token` and `/refresh-token`
- A sign-in of an app through the browser makes two sessions, one for the browser and one for the app. A confirmation or a log out of one does not change the other.

**The confirmation**

- It writes the time of now in `session.createdAt` of this session. The session ID and the token stay. No other session changes. The device list must thus not show this value as the first sign-in.
- **Password:** Each session has 5 tries in 15 minutes, and all sessions of one User together have 20. `Change password` and `Confirm it's you` share these limits. A correct password starts the count again. The counts are in the D1 table `verification`.
- One stolen session can thus not stop the User on another device. The sign-in form has its own limits ([below](#password-reset-by-email-on-the-server)).
- **Linked method:** Duck Bot uses the link flow of Better Auth. The state cookie binds the answer to one browser, and Better Auth examines the session again. Only an account that this User linked before confirms. A different account links nothing and changes no session.
- If the email of the linked account changed at the provider, Better Auth refuses the confirmation. The User logs out and signs in again.
- Google and GitHub get `prompt=select_account`, so the User sees which account confirms. The provider decides if it asks for a password.
- The linked method works only in the browser. On mobile and Desktop, a User without a password selects `Continue on web`.
- If the server does not have the only linked provider now, the User cannot confirm. The dialog says this, and the User stays logged in. After the owner of the server adds the provider again, the confirmation works.

**Change the password**

- Better Auth deletes all sessions and then writes the password, in separate steps on D1. A failure between them logs out each device and keeps the old password. It also makes a new session for this device.
- Duck Bot writes the password and ends the other sessions in [one transaction](../../apps/web/src/server/password.ts). This device keeps its session.
- `Log out my other devices` ends the sessions of web, Desktop, and mobile. Their next request gets 401. A WebSocket ticket from before the log out does not work.
- It also closes the open WebSockets of these devices ([below](#devices-and-sessions-on-the-server)).
- The Pairing of a Desktop stays. The User removes it in Settings → Computers.
- A Coding Agent keeps its access. It has its own `Remove`.
- It also ends the reset links that are not used yet.

## Password reset by email on the server

This is the behavior of Better Auth 1.7.30 and of Duck Bot (#218). Duck Bot has [its own routes](../../apps/web/src/server/password-reset.ts) for the reset. The two POST routes of Better Auth answer 404. Its `GET /reset-password/:token` still answers, but it only redirects, and no token of Duck Bot matches it.

| Subject | Better Auth 1.7.30 | Duck Bot |
|---|---|---|
| Token | Plain text in D1. A setting can hash it | D1 has only the SHA-256 hash of 32 random bytes |
| One use | One statement takes the token | The same transaction examines the link and writes the password |
| Sessions and access of Coding Agents | On D1, it ends the sessions and writes the password in separate steps | One transaction. If it fails, the old password, the sessions, the access, and the link stay |
| Answer | It looks for the account first, and writes more if one exists | It answers first. The search for the account and the email come after the answer (`waitUntil`) |
| Limit | In the memory of each Worker isolate | In D1, in the table `verification` |
| User without a password | It adds a password | No link. See below |

**The link**

- It works one time and for 1 hour. Its address comes from `DUCKBOT_PUBLIC_URL`, never from the request.
- The token is after `#`: `/reset-password#token=…`. The browser does not send this part. Thus Workers Logs, which keep the query of an address, and the `Referer` do not get it. This replaces `?token=` in the first design.
- The page moves the token to its memory and removes it from the address bar and the history. It loads nothing from a different site, and has `Referrer-Policy: no-referrer`.
- A new link does not end the links from before. If a different person asks for links, the User can still use each one. A reset, a password change, or a first password ends all of them.
- A reset ends all sessions of web, Desktop, and mobile. The User then signs in with the new password. If a sign-in with the old password runs at the same time, its session ends too.
- A reset also ends the access of each Coding Agent (#266): the consents, the tokens, and the codes that are not used yet. Each Coding Agent gets 401 on its next request, and must connect again. The email and the reset page say this.
- The access ends in the same transaction. If it cannot end, the old password stays and the link still works.
- An `Allow` that runs during the reset gives no access: Duck Bot examines the session again after Better Auth saved the consent. The route `/oauth2/consent` of Better Auth answers 404, because it skips this check.
- `Log out all` and `Change password` do not end the access of a Coding Agent (owner decision, 29 December 2026).
- Desktop Pairings stay. Each has its own `Remove`.

**Who has an account**

- The page, the answer, and its time are the same for each email.
- **User with only Google or GitHub:** The email has no link. It says that the account has no password, and names the method. Only the owner of the inbox reads this. A reset thus never adds a new way to sign in. The User adds a password in `Ways to sign in`.

**Limits**

| Action | For each | Limit |
|---|---|---|
| Ask for a link | Email | 5 in 1 hour |
| Ask for a link | Network | 20 in 1 hour |
| Wrong password in the sign-in form | Email on one network | 10 in 15 minutes |
| Wrong password in the sign-in form | Network | 100 in 15 minutes |

- The network is the value of `CF-Connecting-IP`. An IPv6 network (/64) is one network.
- At the limit for one email, the last link in the inbox still works. A stranger can use up this limit.
- The sign-in form has no limit for one email over all networks. A stranger could then lock the User out. Thus a person with many networks has more tries.
- A correct password, or a reset, starts the count of this email on this network again.

**The sender**

- One function sends email about the account: [`accountEmailSender`](../../apps/web/src/server/account-email.ts). The first service is Cloudflare Email Service. M42 uses the same function.
- `DUCKBOT_ACCOUNT_EMAIL_FROM` has the address. The binding `ACCOUNT_EMAIL` can send only from it. Without the address, `Forgot password?` does not show, and the server answers 404 for each email.
- Bots and tools do not use this binding. A test runs the email sender of the Bots and searches the code of the harness for the name. The Bots run in the same Worker, so the platform itself does not hide the binding from their code.
- The logs have the User ID and the error code of the service. They have no link, no token, and no email address.

## Devices and sessions on the server

This is the behavior of Duck Bot (#226). A device in the list is one session of Better Auth. Duck Bot has [its own routes](../../apps/web/src/server/devices.ts), because `/list-sessions` needs a new sign-in and sends the tokens.

**The list**

- Each device has the ID of its session, a name, the app, and the last use. The list has no token, no IP address, and no user agent. The ID gives no access: each request needs the token.
- The Desktop app and the Android app send their name at each start. For a browser, the server makes the name from the user agent, for example `Chrome on Windows`. A name is text from the device: the server removes control characters and limits the length.
- An app that sends no name shows a general name, for example `Duck Bot app`.
- The last use is the time of the last HTTP request, correct to approximately 5 minutes. An open chat without a request does not change it.
- `session.createdAt` is the time of the last confirmation. The list does not show it.
- A sign-in of an app through the browser makes two sessions. The list hides the browser session until the User opens Duck Bot in that browser. A log out of the app also ends a hidden session.
- A new sign-in in the same browser without a log out before it leaves the old session in the list until it expires.

**A log out**

- `Log out` of one device and `Log out all` need a sign-in from the last day. This device never ends in this way: it uses the usual log out.
- Each way that ends a session also closes its open WebSockets, with the code 4401:
  - A log out of a device, of all other devices, or of this device
  - A change of the password with `Log out my other devices`
  - A password reset
- The device then reads its session again, gets 401, and shows the sign-in page. The Desktop app first shows `Sign in to continue`, as after each session that ended. Drafts stay for the same User.
- A Run and a Routine continue. They belong to the Bot, not to a session.
- A Desktop Pairing is not a session. It stays, and the User removes it in Settings → Computers.
- If the server cannot close a WebSocket after two tries, the log has `ws.close_failed`. The session is ended in each case: each new request gets 401.

**Notifications**

- Each push subscription and each phone has the ID of the session that registered it. Before each notification, `UserHub` reads the sessions from D1. It sends nothing to a device whose session was ended, and deletes its record. A session that only expired keeps its notifications until the app shows the sign-in page.
- A record from before #226 has no session. At its next start, each device registers again with its session.
- Until then, an old record stays while an old session without its own record can be its owner. Such a session is from the same type, or from an app of an unknown type.
- If two old phones did not start again and the User logs out one, that phone can thus still get notifications. They end when the other phone starts, or when no old session is left.
- If a different User signs in to the same browser, the browser notifications of the earlier User go off.

**Coding Agents**

- A Coding Agent is not a device, and the list does not show it. A log out and a password change do not end the access of an agent that has the scope `offline_access`. Usual agents have this scope. A [password reset](#password-reset-by-email-on-the-server) ends the access of each Coding Agent. The User removes a Coding Agent in `Agents with access`.

## Account picture on the server

The code is from #222. The route is `/api/me/picture`: `PUT` saves a picture, `GET` with `?id=` reads it, and `DELETE` removes it.

- The file is in R2 at `pictures/<user>/<id>`. The column `user.image` has `picture:<id>`. A picture address from Google or GitHub in this column is not used.
- The server reads the type from the bytes, not from the name or the header. It stops an upload at 5 MB.
- The server removes the metadata before it saves the file: Exif, XMP, IPTC, comments, unknown parts, and all data after the end of the picture. It keeps only the orientation and the color profile. The code is in [`picture-metadata.ts`](../../packages/domain/src/picture-metadata.ts). It has a list of the parts to keep, so a new type of metadata also goes away.
- The server saves the new file, changes the record, and then deletes the old file. If a step fails, the old picture stays. The callback `cleanAccountPictures` of `UserHub` deletes a file that a failure leaves. It runs 10 minutes after each change and tries again after a failure.
- The user ID in the key comes from the session. The ID of a picture of a different User gives `not_found`, the same as an ID that does not exist.
- Each picture has a new ID, and a response is never in a cache. Thus a new picture shows immediately, and a different User of the same browser cannot see the old one.
- A second window or device gets the new picture when the User opens or selects it. No new sign-in is necessary.

## Data download on the server

The code is from #227. The route is `/api/me/data-download`: `POST` starts the work, `GET` reads its state, and `DELETE` with `?id=` is `Stop`. `/api/me/data-download/file?id=` gives the ZIP file. [Data Download](../architecture/cloudflare.md#data-download) has the mechanism.

| Folder or file | Content |
|---|---|
| `README.txt`, `contents.json` | A short explanation, and all files with the number of records |
| `memory/` | The Profile that all Bots share |
| `bots/<bot>/` | Messages, reactions, Memory, Tasks, Routines, Triggers, chat files, and reports |
| `groups/<group>/`, `channels/<channel>/` | Members, messages, Threads, reactions, and chat files. Archived ones too |

- **Permitted data:** Only the columns in two lists can be in the file: `tables.ts` for the Durable Objects, and `plan()` in `data-downloads.ts` for D1. Settings, Approvals, work steps, the output of Coding Agents, thinking text, and cards are not in it.
- **Secrets:** Each text loses the values of the Vault, the tokens of the MCP sign-ins, and each text that looks like a key. This includes tool results, names, text files, and reports. The private link of a report also goes away. If a Secret store does not answer, there is no file. Duck Bot does not know the exact value of a Secret that was deleted, or that it cannot open. For such a value, only the check for texts that look like a key remains.
- **Pictures and PDF files:** They are in the file as the User or the Bot saved them. Duck Bot does not search inside them.
- **Access:** `POST` and the file need a sign-in from the last day. The ID of a download of a different User gives `not_found`. No address has a User ID.
- **One file:** A second request during the work gets the same work. A new file replaces the old one.
- **Data that changes during the work:** The file can have it or not. If the User deletes a Bot during the work, its other data is not in the file.
- **Earlier apps:** An app from before #227 cannot read the Desk type `data-download`. The server leaves these items out, unless the app sends `?downloads=1`.

## Account deletion on the server

The code is from #231 and #236. The route is `/api/me/deletion`: `GET` gives the counts and the final date, and `POST` with the email of the account starts the deletion. `POST /api/me/deletion/keep` keeps the account. [Account Deletion](../architecture/cloudflare.md#account-deletion) has the steps, the saved state, and the list of all entry points.

- The production default for `ACCOUNT_DELETION` is `on`. An operator can disable new deletion requests.
- With deletion disabled, the row shows `Not available yet`. The route returns 404.
- A deletion request stops the account immediately (#231). The User can select `Keep account` during the next seven days (#236).
- Recovery remains available if the operator disables new requests. After seven days, the server starts permanent removal (#239).

The owner made these decisions on 28 December 2026 ([#231](https://github.com/AdamAbd/duckbot/issues/231)).

| Question | Decision |
|---|---|
| Does the deletion work on a server without an email sender? | Yes. The server then sends no email. |
| Where does the User see the final date? | In step 2, before the User confirms. The sign-in page of the same device shows it again. After a new sign-in, `Keep your account?` shows it. |
| Does the dialog promise an email? | No. |

The sign-in page knows the date on the device that started the deletion. On a different device, `Keep your account?` shows the date after the User signs in.

`Keep account` does not ask `Confirm it's you`. The deletion ended all sessions, so the User signed in again during the 7 days, and `Keep account` removes nothing.

---

## M41: Sign-in and devices

**Result:** The User recognizes each device and can end its access.

**Scope**

- Save the picture in the file storage of the User. Accept PNG, JPEG, and WebP. Remove location data from the image. Done in #222.
- Add routes for the session list, one log out, and all other log outs. Use routes of Duck Bot, not of Better Auth. Done in #226.
- Save a device name with each session. The Desktop app and the Android app send their name. For a browser, read the name from the user agent. Done in #226.
- In Better Auth 1.7.30, the `/list-sessions` route needs a sign-in from the last day. Read the list in a Duck Bot route, so that the page opens without a new sign-in. Done in #226.
- Do not send a session token to the client in the list. Use the ID of the session, which gives no access. Done in #226.
- Change the password with the current password. `Log out my other devices` is on by default. Done in #221.
- Move `Agents with access` from Apps to Account. Done in #217.
- Add `Forgot password?` to the sign-in form. The User enters an email and gets a link. The link works one time and for 1 hour. Done in #218.
- Show the same text for each email, so that nobody can find out who has an account. Limit how often a person can ask for a link. Done in #218.
- A password reset ends all sessions. Done in #218. It also ends the access of all Coding Agents. Done in #266.
- Set up an email sender for the reset link. A self-hosted Worker without an email sender does not show `Forgot password?`. Done in #218.
- `Confirm it's you` appears before a change of sign-in methods, a log out of other devices, a data download, and an account deletion. It appears only if the sign-in is more than one day old. The device list opens without it. Done for the sign-in methods and the password (#221), the devices (#226), the data download (#227), and the account deletion (#231).
- Connect each push subscription to its session. A log out of a device also removes its subscription. Done in #226.
- A log out does not end the Pairing of a Desktop. The User removes the Desktop in Settings → Computers.

**Acceptance**

- [x] After `Log out all`, each other device shows the sign-in page on its next request. This device stays logged in (#226).
- [x] A Routine and an active Run continue after a log out (#226).
- [x] A wrong current password changes nothing and keeps the text of the new password (#221).
- [x] The server refuses to unlink the last sign-in method, also when two requests come at the same time (#217).
- [x] The device list contains no session token (#226).
- [ ] A phone that is logged out from a different device gets no notification. #226 has the server part with tests. The check on a phone is open.
- [x] A reset link works one time. A used or old link shows `This link has expired` and changes nothing (#218).
- [x] The reset page shows the same text for an email with an account and an email without one (#218).
- [x] After a password reset, no Coding Agent has access. `Log out all` does not end this access (#266).
- [x] A removed agent gets no new access token. Its next call to `/mcp` fails (#217).

## M42: Download and delete

**Result:** The User has a copy of the data and can leave.

**Scope**

- Collect chats, files, Memory, Tasks, and Routines in one ZIP file. Never include Secrets, session tokens, or keys. Done in #227.
- Run the work in the background. The User can close the dialog or stop the work. Done in #227.
- Show one Toast and one Desk item when the file is ready. Add the Desk type `data-download` to [routes.md](../architecture/routes.md#desk-type-filters). The link works for 7 days and only for this User. Then delete the file. Done in #227.
- Step 1 of deletion shows what goes and what stays, and offers a download. Done in #231.
- If the download is not ready, step 1 tells the User to wait for it. After deletion, only `Keep account` gives access to the file. #231 has the text and keeps the file. `Keep account` gives the access (#236).
- Step 2 needs the account email. The server checks the text again. Done in #231.
- Deletion immediately stops all Runs and Routines, ends all sessions and agent access, ends each Pairing, and removes push subscriptions. Done in #231.
- The data stays for 7 days. Send an email with the date, if the server has an email sender. Done in #231.
- If the User signs in during the 7 days, show only `Keep your account?` with `Keep account` and `Log out`. Done in #236.
- `Keep account` stops the deletion. Bots and Routines work again, and missed Routines do not run late. The User pairs each Desktop and connects each agent again. Done in #236.
- End the data download and delete its files with `UserHub.deleteDataDownloads()`. Do this before the data of `UserHub` goes away.
- Delete the R2 folder `pictures/<user>/` with the other files ([Account picture on the server](#account-picture-on-the-server)).
- After 7 days, remove the D1 records (with the daily activity rows of [M48](./phase-3-admin.md)), the Durable Object data, the files, the Memory index, and the Secrets.
- Use `UserHub.deleteBot` for each Bot, also for the Chief of Staff ([Bot Deletion](../architecture/cloudflare.md#bot-deletion)).
- If one step fails, continue from that step. Do not show the account again as active. Done in #231 for the stop.

**Not in scope:** Duck Bot does not delete emails, code, or files that Bots made in other Apps or on a computer. It does not cancel an account with a vendor.

**Acceptance**

- [x] The ZIP file opens, and its record counts match the account (#227).
- [x] A test with known Secret values finds none of them in the ZIP file (#227).
- [x] A different User cannot open the link. The link fails after 7 days (#227).
- [x] During the 7 days, no Run starts and no App gets a request (#231).
- [x] `Keep account` returns all chats, files, Memory, Tasks, and Routines (#236).
- [ ] After the 7 days, no data of the User remains in D1, Durable Objects, R2, or Vectorize.
- [x] After deletion, a Desktop, an agent, and an old session get no access (#231).
- [ ] A failed step continues and does not delete data of a different User.

## Sources

- [Better Auth: session management](https://www.better-auth.com/docs/concepts/session-management)
- [Better Auth: users and accounts](https://www.better-auth.com/docs/concepts/users-accounts)

/* Duck Bot Web Push service worker (M2).
 *
 * Shows the notifications of the selected card (`Needs you` or `Everything`). The payload carries fixed sentences and ids only (never chat
 * text, Memory, or Secret values). Approval notifications get Deny and Approve actions (D8): the
 * action calls the same approval route as the app, with the session cookie. The server
 * ApprovalStore decides; this file never trusts the payload beyond the ids. It knows an answer from
 * here by its `Referer` (the address of this file), and can refuse it: the User then answers on Desk.
 */

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  event.waitUntil(showPush(data));
});

async function showPush(data) {
  const title = typeof data.title === "string" ? data.title.slice(0, 80) : "Duck Bot";
  const check = data.kind === "approval-needed" && typeof data.title !== "string";
  let body = typeof data.body === "string" ? data.body.slice(0, 160) : "";
  const url = typeof data.url === "string" && data.url.startsWith("/") ? data.url : "/desk";
  let approval =
    data.approval && typeof data.approval.bot === "string" && typeof data.approval.id === "string"
      ? { bot: data.approval.bot, id: data.approval.id }
      : null;
  if (check) {
    approval = null;
    body = "Open Desk to check this request.";
    // An offline browser can receive the push after another device has answered.
    if (typeof data.deskItemId === "string") {
      try {
        const response = await fetch("/api/desk/" + encodeURIComponent(data.deskItemId), {
          credentials: "include",
          cache: "no-store",
          signal: AbortSignal.timeout(5000),
        });
        const item = response.ok ? await response.json() : null;
        if (item?.type === "approval") {
          const end = Date.parse(item.meta?.expiresAt);
          if (item.state === "resolved") body = "This request was answered.";
          else if (item.state === "expired" || end <= Date.now()) body = "This request expired.";
          else if (item.state === "open" && end > Date.now()) {
            body = "Needs your approval.";
            if (
              typeof data.bot === "string" &&
              item.botId === data.bot &&
              item.refId === data.approvalId &&
              typeof data.approvalId === "string"
            ) {
              approval = { bot: data.bot, id: data.approvalId, byId: true };
            }
          }
        }
      } catch {
        // Keep the link to Desk without action buttons.
      }
    }
  }
  return self.registration.showNotification(title, {
    body,
    icon: "/push-icon.png",
    badge: "/push-badge.png",
    tag: typeof data.deskItemId === "string" ? data.deskItemId : undefined,
    data: { url, approval },
    actions: approval
      ? [
          { action: "deny", title: "Deny" },
          { action: "approve", title: "Approve" },
        ]
      : [],
  });
}

async function openUrl(url) {
  // Only a page that this worker controls can go to the item. One click permits one `focus` or one `openWindow`,
  // so there is no second try with a new window.
  const [client] = await self.clients.matchAll({ type: "window" });
  if (!client || !("navigate" in client)) {
    await self.clients.openWindow(url);
    return;
  }
  await client.focus().catch(() => undefined);
  await client.navigate(url);
}

self.addEventListener("notificationclick", (event) => {
  const { url = "/desk", approval = null } = event.notification.data || {};
  event.notification.close();
  if (approval && (event.action === "approve" || event.action === "deny")) {
    const path = `/api/bots/${encodeURIComponent(approval.bot)}/approvals/${encodeURIComponent(approval.id)}`;
    event.waitUntil(
      fetch(approval.byId ? path + "?by=id" : path, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ approved: event.action === "approve" }),
      }).then(
        (res) => (res.ok ? undefined : openUrl(url)),
        () => openUrl(url),
      ),
    );
    return;
  }
  event.waitUntil(openUrl(url));
});

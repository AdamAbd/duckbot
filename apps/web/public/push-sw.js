/* Duck Bot Web Push service worker (M2).
 *
 * Shows `Needs you` notifications. The payload carries fixed sentences and ids only (never chat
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
  const title = typeof data.title === "string" ? data.title.slice(0, 80) : "Duck Bot";
  const body = typeof data.body === "string" ? data.body.slice(0, 160) : "";
  const url = typeof data.url === "string" && data.url.startsWith("/") ? data.url : "/desk";
  const approval =
    data.approval && typeof data.approval.bot === "string" && typeof data.approval.id === "string"
      ? { bot: data.approval.bot, id: data.approval.id }
      : null;
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      tag: typeof data.deskItemId === "string" ? data.deskItemId : undefined,
      data: { url, approval },
      actions: approval
        ? [
            { action: "deny", title: "Deny" },
            { action: "approve", title: "Approve" },
          ]
        : [],
    }),
  );
});

async function openUrl(url) {
  const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  for (const client of windows) {
    if ("focus" in client) {
      await client.focus().catch(() => undefined);
      // It refuses a page that this worker does not control. Then a new window shows the item.
      const opened = "navigate" in client && (await client.navigate(url).then(Boolean, () => false));
      if (opened) return;
      break;
    }
  }
  await self.clients.openWindow(url);
}

self.addEventListener("notificationclick", (event) => {
  const { url = "/desk", approval = null } = event.notification.data || {};
  event.notification.close();
  if (approval && (event.action === "approve" || event.action === "deny")) {
    const path = `/api/bots/${encodeURIComponent(approval.bot)}/approvals/${encodeURIComponent(approval.id)}`;
    event.waitUntil(
      fetch(path, {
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

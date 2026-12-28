import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import { startServers } from "../servers";
import { COS, Studio, hasText, until } from "./studio";
import { SAMPLE } from "./sample";

/** Desk and Memory, Routines, Groups and Channels, Tasks, Email for Bots. */

let s: Studio;
const dialog = (text: string) => `!!document.querySelector('[role="dialog"]') && ${hasText(text)}`;

/** Create a Routine by chat. Duck Bot asks the User first, so approve it. */
async function createRoutine(routine: { title: string; prompt: string; schedule: string }) {
  const runId = await s.send(COS, `/tool create_routine ${JSON.stringify(routine)}`);
  const approval = await until(async () =>
    (await s.api.listApprovals(COS, "pending")).find((a) => a.runId === runId && a.toolName === "create_routine"),
  );
  await s.api.resolveApproval(COS, approval.id, { approved: true });
  // The answer starts a follow-up turn. A message sent before that one ends steers it.
  await until(async () => (await s.api.listTurns(COS)).every((t) => t.status !== "working"));
  return until(async () => (await s.api.listRoutines()).routines.find((r) => r.title === routine.title));
}

beforeAll(async () => {
  const servers = await startServers({ webPort: 3202, emulatePort: 4202, fakePort: 4302 });
  s = new Studio(servers, [
    "04-desk-and-memory",
    "05-routines",
    "07-groups-and-channels",
    "08-tasks",
    "17-email-for-bots",
  ]);
  await s.signUp();
  await s.seedBots();
  s.signIn();
});
afterAll(() => s?.close());

describe("Routines", () => {
  it("saves the empty agenda, the agenda, and one Routine", async () => {
    await s.shoot("05-routines", "agenda-empty", { path: "/routines", ready: hasText("No routines yet") });
    // Daily Routines only: the agenda has the same rows on each day of the week.
    const routine = await createRoutine({
      title: "Morning brief",
      prompt: "Write my morning brief",
      schedule: "0 7 * * *",
    });
    await createRoutine({ title: "Check open invoices", prompt: "Check the open invoices", schedule: "0 13 * * *" });
    await createRoutine({ title: "Plan tomorrow", prompt: "Plan tomorrow", schedule: "30 18 * * *" });
    await s.shoot("05-routines", "agenda", { path: "/routines", ready: hasText("Morning brief"), keepClock: true });
    await s.shoot("05-routines", "routine-details", {
      path: `/routines?routine=${routine.id}&rbot=${COS}`,
      ready: dialog("Last Run"),
      keepClock: true,
    });
  });
});

describe("Desk and Memory", () => {
  it("saves the Desk and the Memory pages", async () => {
    await s.ask(COS, "/memory Prefers short replies");
    await s.ask(COS, "/memory The team meets each Tuesday");
    await s.ask(COS, "I always want bullet points in summaries");
    await s.api.setProfileEntry(COS, { key: "role", value: "Product manager" });
    expect((await s.api.dreamNow(COS)).outcome).toBe("done");
    await s.shoot("04-desk-and-memory", "desk-empty", {
      path: "/desk?type=secret-request",
      ready: hasText("Nothing matches this filter"),
    });
    await s.send("research-bot", "/send dana@example.com The launch moves to Friday");
    await until(async () => (await s.api.listApprovals("research-bot", "pending"))[0]);
    // A chat Approval stays in the chat. A Routine puts its Approval on Desk.
    const routine = await createRoutine({
      title: "Reply to Dana",
      prompt: "/send dana@example.com The launch moves to Friday",
      schedule: "0 9 * * *",
    });
    await s.api.runRoutineNow(COS, routine.id);
    await until(async () => (await s.api.listDesk()).needsYou.find((d) => d.type === "approval"));
    await s.shoot("04-desk-and-memory", "desk", {
      path: "/desk",
      ready: `${hasText("Needs you")} && ${hasText("Memory updated overnight")}`,
    });
    const memory = `/chat/${COS}?panel=memory`;
    await s.shoot("04-desk-and-memory", "memory", { path: memory, ready: hasText("Long-term memory") });
    await s.shoot("04-desk-and-memory", "long-term-memory", {
      path: `${memory}&view=long-term`,
      ready: hasText("Prefers short replies"),
    });
    await s.shoot("04-desk-and-memory", "memory-changes", {
      path: `${memory}&view=changes`,
      ready: hasText("I always want bullet points"),
    });
  });
});

describe("Email for Bots", () => {
  it("saves the Email settings and an email that waits for an Approval", async () => {
    const settings = await s.api.updateEmailSettings({ allowedSenders: ["dana@example.test"] });
    const to = settings.addresses.find((a) => a.botSlug === "code-bot")!.address;
    const draft = {
      to: SAMPLE.email,
      subject: "Re: Weekly report",
      body: "The report is ready. Three tasks are open.",
    };
    const raw = [
      `From: ${SAMPLE.user} <${SAMPLE.email}>`,
      `To: ${to}`,
      "Subject: Weekly report",
      "Message-ID: <weekly-report@example.test>",
      `Date: ${new Date().toUTCString()}`,
      "MIME-Version: 1.0",
      "Content-Type: text/plain; charset=utf-8",
      "",
      "Please send me the weekly report.",
      `/tool send_email ${JSON.stringify(draft)}`,
      "",
    ].join("\r\n");
    const query = new URLSearchParams({ from: SAMPLE.email, to });
    const res = await fetch(`${s.servers.webUrl}/cdn-cgi/local/email?${query}`, {
      method: "POST",
      headers: { "content-type": "message/rfc822" },
      body: raw,
    });
    expect(res.ok).toBe(true);
    await until(async () => (await s.api.listApprovals("code-bot", "pending"))[0]);
    await s.shoot("17-email-for-bots", "email-approval", {
      path: "/desk?type=approval&bot=code-bot",
      ready: hasText("The report is ready."),
    });
    await s.shoot("17-email-for-bots", "email-settings", {
      path: `/chat/${COS}?settings=account`,
      ready: hasText(to),
      prepare: () => {
        s.browser.js(`(() => {
          const text = [...document.querySelectorAll('[role="dialog"] *')].filter((e) => e.childElementCount === 0 && e.textContent.includes(${JSON.stringify(to)}))[0];
          (text.closest('[data-slot="list-section"]') ?? text).scrollIntoView({ block: "start" });
          return true;
        })()`);
      },
    });
  });
});

describe("Triggers", () => {
  it("saves the card of a new Trigger, and its error", async () => {
    const trigger = {
      app: "github",
      event: "GITHUB_ISSUE_ADDED_EVENT",
      title: "New issue in acme/shop",
      prompt: "Read the new issue. Write a short summary and propose the next step.",
    };
    await s.send("code-bot", `/tool create_trigger ${JSON.stringify(trigger)}`);
    const card = { path: "/chat/code-bot", ready: hasText(`Add a Trigger: ${trigger.title}`) };
    await s.shoot("05-routines", "trigger-approval", card);
    await s.shoot("05-routines", "trigger-not-connected", {
      ...card,
      prepare: () => {
        s.browser.clickButton("Approve", { last: true });
        s.browser.waitText("GitHub is not connected.");
      },
    });
  });
});

describe("Tasks", () => {
  it("saves the list, the board, one Task, New task, and the empty and removed pages", async () => {
    await s.shoot("08-tasks", "empty", { path: "/tasks", ready: hasText("No tasks yet") });
    const prices = await s.api.createTask({
      bot: "research-bot",
      title: "Collect competitor prices",
      labels: ["pricing"],
    });
    const page = await s.api.createTask({
      bot: "code-bot",
      title: "Ship the price page",
      labels: ["web"],
      dependsOn: [prices.id],
      link: "https://github.com/acme/shop/pull/42",
    });
    for (const [title, status] of [
      ["Draft the launch post", "in_progress"],
      ["Weekly summary", "blocked"],
      ["Book the meeting room", "done"],
    ] as const) {
      await s.api.createTask({ bot: COS, title, status });
    }
    const ready = hasText("Ship the price page");
    await s.shoot("08-tasks", "list", { path: "/tasks", ready });
    await s.shoot("08-tasks", "board", { path: "/tasks?view=board", ready });
    await s.shoot("08-tasks", "filter", {
      path: "/tasks?bot=chief-of-staff",
      ready: hasText("Weekly summary"),
      prepare: () => {
        s.browser.click('button[aria-label="Filter Tasks"]');
        s.browser.waitFor(`!!document.querySelector('[role="menu"][data-open]')`);
      },
    });
    await s.shoot("08-tasks", "no-match", {
      path: "/tasks?bot=code-bot&status=blocked",
      ready: hasText("No matching Tasks"),
    });
    await s.shoot("08-tasks", "removed", {
      path: "/tasks?task=task_missing",
      ready: hasText("Task no longer available"),
    });
    await s.shoot("08-tasks", "task-details", {
      path: `/tasks?task=${page.id}`,
      ready: `!!document.querySelector('[data-slot="task-panel"]') && ${hasText("Waits on")}`,
    });
    await s.shoot("08-tasks", "new-task", {
      path: "/tasks",
      ready,
      prepare: () => {
        s.browser.clickButton("New task");
        s.browser.waitFor(`!!document.querySelector("#task-title")`);
      },
    });
  });
});

describe("Groups and Channels", () => {
  it("saves a Group, a Channel, a Thread, and a Handoff, and has every picture", async () => {
    const bots = [COS, "research-bot"];
    const open = (button: string, ready: string) => () => {
      s.browser.clickButton(button);
      s.browser.waitFor(ready);
    };
    const menu = `!!document.querySelector('[role="menu"][data-open]')`;
    await s.shoot("07-groups-and-channels", "new-menu", {
      path: "/tasks",
      ready: hasText("Tasks"),
      prepare: () => {
        // The wide window shows the sidebar from the start.
        s.browser.js(`document.querySelector('button[aria-label="Show sidebar"]')?.click() ?? true`);
        open("New Bot, Group or Channel", menu)();
      },
    });
    await s.shoot("07-groups-and-channels", "new-channel", {
      path: `/chat/${COS}?new=channel`,
      ready: dialog("New Channel"),
    });
    await s.shoot("07-groups-and-channels", "new-group", {
      path: `/chat/${COS}?new=group`,
      ready: dialog("New Group"),
    });
    const group = await s.api.createGroup({ name: "Launch team", bots, responderMode: "all", roundLimit: 1 });
    await s.api.postGroupMessage(group.id, "Plan the launch post");
    await s.shoot("07-groups-and-channels", "group", {
      path: `/groups/${group.id}`,
      ready: hasText("Round limit reached"),
    });
    const page = { path: `/groups/${group.id}`, ready: hasText("Round limit reached") };
    await s.shoot("07-groups-and-channels", "group-menu", { ...page, prepare: open("Group options", menu) });
    await s.shoot("07-groups-and-channels", "who-replies", {
      ...page,
      prepare: () => {
        open("Group options", menu)();
        s.browser.js(
          `[...document.querySelectorAll('[role="menuitem"]')].find((m) => m.textContent === "Who replies").click() ?? true`,
        );
        s.browser.waitFor(`document.querySelectorAll('[role="dialog"] [role="radio"]').length === 4`);
      },
    });
    const old = await s.api.createGroup({ name: "Old launch", bots });
    await s.api.updateGroup(old.id, { archived: true });
    await s.shoot("07-groups-and-channels", "group-archived", {
      path: `/groups/${old.id}`,
      ready: hasText("This group is archived."),
    });
    const channel = await s.api.createChannel({ name: "pricing", description: "Price checks.", bots });
    const { threadId } = await s.api.postThread(channel.slug, {
      markdown: "Check the price of the Pro plan",
      labels: { status: "open" },
    });
    await until(async () => (await s.api.getThread(channel.slug, threadId)).replies.length >= 1);
    const path = `/channels/${channel.slug}`;
    await s.shoot("07-groups-and-channels", "channel", {
      path,
      ready: `!!document.querySelector('[data-slot="reply-summary"]') && ${hasText("Pro plan")}`,
    });
    await s.shoot("07-groups-and-channels", "thread", { path: `${path}?thread=${threadId}`, ready: hasText("Echo:") });
    const handoff = { bot: "research-bot", task: "/send sam@example.com The price table is ready" };
    await s.ask(COS, `/tool delegate_task ${JSON.stringify(handoff)}`);
    await s.shoot("07-groups-and-channels", "handoff", {
      path: `/chat/${COS}`,
      ready: `!!document.querySelector('button[aria-label="Handoff options for Research Bot"]')`,
    });
    s.expectComplete();
  });
});

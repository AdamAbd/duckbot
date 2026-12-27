import { afterAll, beforeAll, describe, it } from "vite-plus/test";
import { startServers } from "../servers";
import { COS, PASSWORD, Studio, hasText, until } from "./studio";
import { SAMPLE } from "./sample";

/** Account access, Page recovery, Chat and replies, Approvals and Secrets. */

let s: Studio;
const chat = (bot: string) => `/chat/${bot}`;
const button = (name: string) =>
  `[...document.querySelectorAll("button")].some((b) => b.textContent.trim() === ${JSON.stringify(name)})`;

beforeAll(async () => {
  const servers = await startServers({ webPort: 3201, emulatePort: 4201, fakePort: 4301 });
  s = new Studio(servers, ["01-account-access", "02-chat-and-replies", "03-approvals-and-secrets", "14-page-recovery"]);
});
afterAll(() => s?.close());

describe("Account access and Page recovery", () => {
  it("saves the signed-out pages", async () => {
    const signIn = hasText("Sign in to Duck Bot");
    await s.shoot("01-account-access", "sign-in", { path: "/sign-in", ready: signIn });
    await s.shoot("01-account-access", "sign-up", { path: "/sign-up", ready: hasText("Create your Duck Bot account") });
    await s.shoot("01-account-access", "sign-in-error", {
      path: "/sign-in",
      ready: signIn,
      prepare: () => {
        s.browser.fill("input[type=email]", SAMPLE.email);
        s.browser.fill("input[type=password]", `${PASSWORD}-wrong`);
        s.browser.clickButton("Sign in");
        s.browser.waitText("Incorrect email or password. Try again.");
      },
    });
    await s.shoot("14-page-recovery", "not-found", {
      path: "/no-such-page",
      ready: hasText("404"),
      withoutScripts: true,
    });
    await s.shoot("14-page-recovery", "server-error", { path: "/500", ready: hasText("500"), withoutScripts: true });
  });
});

describe("Chat and replies", () => {
  it("saves the first run", async () => {
    await s.signUp();
    s.signIn();
    await s.shoot("02-chat-and-replies", "first-model-key", {
      path: chat(COS),
      ready: hasText("Which model key do you have?"),
    });
  });

  it("saves a conversation, a failed step, a question, and the mention menu", async () => {
    await s.seedBots();
    await s.ask(COS, "Compare the prices of three project tools");
    await s.ask(COS, "/read project tool prices");
    await s.shoot("02-chat-and-replies", "steps-open", {
      path: chat(COS),
      ready: hasText("Echo: Compare the prices"),
      prepare: () => {
        s.browser.messageAction("bot", "Show steps");
        s.browser.waitText("Worked for");
      },
    });
    await s.ask(COS, "Put the result in a **short list** with a link to each source");
    const conversation = { path: chat(COS), ready: hasText("Echo: Put the result") };
    await s.shoot("02-chat-and-replies", "conversation", conversation);
    await s.shoot("02-chat-and-replies", "message-actions", {
      ...conversation,
      prepare: () => {
        s.browser.js(
          `(async () => { const m = [...document.querySelectorAll('[data-sender="bot"] [data-slot="message-actions"]')].at(-1); m.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerType: "mouse" })); await new Promise((r) => setTimeout(r, 100)); m.querySelector('button[aria-label="More actions"]').click(); return true; })()`,
        );
        s.browser.waitFor(`!!document.querySelector('[role="menu"][data-open] [role="menuitem"]')`);
      },
    });
    await s.shoot("02-chat-and-replies", "message-menu", {
      ...conversation,
      prepare: () => {
        s.browser.js(
          `(() => { [...document.querySelectorAll('[data-sender="bot"] [data-slot="message-actions"]')].at(-1).dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerType: "touch" })); return true; })()`,
        );
        s.browser.waitFor(`!!document.querySelector('[data-slot="lifted-message"]')`);
      },
    });
    const [question, reply] = (await s.api.listMessages(COS)).slice(-2);
    await s.api.setReaction(COS, question!.id, "👀");
    await s.api.setReaction(COS, reply!.id, "👍");
    const reactions = {
      ...conversation,
      ready: `document.querySelectorAll('[data-slot="message-reactions"]').length === 2`,
    };
    const last = `[...document.querySelectorAll('[data-sender="bot"] [data-slot="message-actions"]')].at(-1)`;
    const openQuick = () => {
      s.browser.js(`${last}.focus() ?? true`);
      s.browser.press("e");
      s.browser.waitFor(`document.activeElement?.getAttribute("aria-label") === "React 👍"`);
    };
    const smileys = `!!document.querySelector('section[aria-label="Smileys"] button')`;
    await s.shoot("02-chat-and-replies", "reactions", { ...reactions, prepare: openQuick });
    await s.shoot("02-chat-and-replies", "all-emojis", {
      ...reactions,
      prepare: () => {
        openQuick();
        s.browser.clickButton("All emojis");
        s.browser.waitFor(smileys);
      },
    });
    await s.shoot("02-chat-and-replies", "all-emojis-touch", {
      ...reactions,
      prepare: () => {
        s.browser.js(
          `(() => { ${last}.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerType: "touch" })); return true; })()`,
        );
        s.browser.waitFor(`!!document.querySelector('[data-slot="lifted-message"]')`);
        s.browser.clickButton("All emojis");
        s.browser.waitFor(`!!document.querySelector('[data-slot="drawer-content"]') && ${smileys}`);
      },
    });
    await s.shoot("02-chat-and-replies", "sidebar-open", { ...conversation, sidebar: "open" });
    await s.shoot("02-chat-and-replies", "mention-menu", {
      ...conversation,
      prepare: () => {
        const menu = `!!document.querySelector('[role="option"]')`;
        s.browser.typeInComposer("@");
        try {
          s.browser.waitFor(menu, 5_000);
        } catch {
          // The menu does not open again for the same "@".
          s.browser.press("Backspace");
          s.browser.typeInComposer("@");
          s.browser.waitFor(menu);
        }
      },
    });
    await s.ask(COS, "/fail");
    await s.shoot("02-chat-and-replies", "failed-step", { path: chat(COS), ready: hasText("/fail") });
    await s.ask(COS, "/openui question");
    await s.shoot("02-chat-and-replies", "question", { path: chat(COS), ready: hasText("Which report?") });
  });
});

describe("Approvals and Secrets", () => {
  it("saves a waiting Approval, a denied Approval, and a Secret request", async () => {
    const bot = "research-bot";
    await s.send(bot, "/send dana@example.com The launch moves to Friday");
    const approval = await until(async () => (await s.api.listApprovals(bot, "pending"))[0]);
    await s.shoot("03-approvals-and-secrets", "approval", { path: chat(bot), ready: button("Approve") });
    await s.api.resolveApproval(bot, approval.id, { approved: false });
    await s.shoot("03-approvals-and-secrets", "denied", { path: chat(bot), ready: hasText("You denied") });
    await s.send("code-bot", "/secret GITHUB_TOKEN api.github.com");
    await s.shoot("03-approvals-and-secrets", "secret-request", {
      path: chat("code-bot"),
      ready: `!!document.querySelector('input[placeholder="Paste key"]')`,
    });
  });

  // Last: this Run works for 60 seconds.
  it("saves a Bot that works, and has every picture", async () => {
    await s.send(COS, "/slowstep 60");
    await s.shoot("02-chat-and-replies", "working", {
      path: chat(COS),
      ready: `!!document.querySelector('button[aria-label="Stop"]')`,
    });
    s.expectComplete();
  });
});

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { quoteOf, withChatFiles, withFileNames, type ChatFile } from "@duckbot/domain";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import { startServers } from "../servers";
import { COS, PASSWORD, Studio, hasText, until } from "./studio";
import { SAMPLE } from "./sample";

/** A PDF of one page with one line of text. */
const PDF = `%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj
4 0 obj<</Length 44>>stream
BT /F1 28 Tf 72 700 Td (Launch plan) Tj ET
endstream endobj
5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj
trailer<</Root 1 0 R>>
%%EOF`;

/** The browser drags files over the chat panel, and drops them. */
const dragFiles = (drop: boolean, big = false) => `(async () => {
  const canvas = Object.assign(document.createElement("canvas"), { width: 160, height: 160 });
  const pen = canvas.getContext("2d");
  pen.fillStyle = "#e8b931"; pen.fillRect(0, 0, 160, 160);
  pen.fillStyle = "#0b4eb6"; pen.fillRect(40, 40, 80, 80);
  const photo = await new Promise((r) => canvas.toBlob(r, "image/png"));
  const dataTransfer = new DataTransfer();
  const files = ${big}
    ? [new File([new Uint8Array(5 * 1024 * 1024 + 1)], "deck-final.pdf", { type: "application/pdf" }), new File(["x"], "demo.mov", { type: "video/quicktime" })]
    : [new File([photo], "photo.png", { type: "image/png" }), new File([${JSON.stringify(PDF)}], "launch-plan.pdf", { type: "application/pdf" })];
  for (const file of files) dataTransfer.items.add(file);
  const target = document.querySelector("main");
  for (const type of ${drop} ? ["dragenter", "dragover", "drop"] : ["dragenter", "dragover"])
    target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer }));
  return true;
})()`;
const COMPOSER_READY = `document.querySelectorAll('[data-slot="composer"] [data-slot="attachment-tile"][data-file-state="idle"]').length`;
const READY_FILES = `document.querySelectorAll('[data-slot="attachment-tile"][data-file-state="idle"]').length`;

/** The uploads stop at 62%, so a message waits for its files. */
const STOP_UPLOADS = `(() => {
  XMLHttpRequest.prototype.send = function () {
    this.upload.dispatchEvent(new ProgressEvent("progress", { lengthComputable: true, loaded: 62, total: 100 }));
  };
  return true;
})()`;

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
    await s.shoot("02-chat-and-replies", "selected-text", {
      ...conversation,
      prepare: () => {
        s.browser.js(
          `(() => { getSelection().selectAllChildren([...document.querySelectorAll('[data-sender="bot"] strong')].at(-1)); return true; })()`,
        );
        s.browser.waitFor(`document.querySelector('[data-slot="message-selection-bar"]')?.textContent === "ReplyCopy"`);
      },
    });
    await s.shoot("02-chat-and-replies", "reply-quote", {
      ...conversation,
      prepare: () => {
        s.browser.js(
          `[...document.querySelectorAll('[data-sender="bot"] [data-slot="message-actions"]')].at(-1).focus() ?? true`,
        );
        s.browser.press("r");
        s.browser.waitFor(`!!document.querySelector('[data-slot="composer"] [data-slot="quote"]')`);
        s.browser.typeInComposer("Which one is cheaper?");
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
    const quote = quoteOf({ messageId: reply!.id, author: "bot", text: "The first tool costs $12 for each person." });
    await s.ask(COS, "Which one is cheaper?", { duckbotQuote: quote });
    await s.shoot("02-chat-and-replies", "sent-quote", {
      path: chat(COS),
      ready: `!!document.querySelector('button[data-slot="quote"]') && ${hasText("Duck Bot quote")}`,
    });
    // Before the failed step, so that the list has one clear day.
    await s.shoot("02-chat-and-replies", "work-idle", {
      path: `${chat(COS)}?panel=work`,
      ready: `${hasText("Not working right now")} && ${hasText("Activity today")}`,
    });
    await s.ask(COS, "/fail");
    await s.shoot("02-chat-and-replies", "failed-step", { path: chat(COS), ready: hasText("/fail") });
    await s.ask(COS, "/openui question");
    await s.shoot("02-chat-and-replies", "question", { path: chat(COS), ready: hasText("Which report?") });
  });
});

const sendDuringUpload = () => {
  s.browser.js(STOP_UPLOADS);
  s.browser.js(dragFiles(true));
  s.browser.waitText("Uploading 62%");
  s.browser.typeInComposer("Does the plan match the photo?");
  s.browser.press("Enter");
  s.browser.waitFor(`!!document.querySelector('button[aria-label="Cancel send"]')`);
};

describe("Attached files", () => {
  const bot = "code-bot";
  const empty = { path: chat(bot), ready: `!!document.querySelector('[contenteditable="true"]')` };
  const attach = () => {
    s.browser.js(dragFiles(true));
    s.browser.waitFor(`${READY_FILES} === 2`);
  };

  it("saves a message that waits for its files", async () => {
    await s.shoot("02-chat-and-replies", "send-waits", { ...empty, prepare: sendDuringUpload });
  });

  it("saves the tiles, the preview, the drop area and the refused files", async () => {
    await s.shoot("02-chat-and-replies", "draft-files", { ...empty, prepare: attach });
    await s.shoot("02-chat-and-replies", "file-preview", {
      ...empty,
      prepare: () => {
        attach();
        s.browser.js(`(document.querySelector('button[aria-label="Open launch-plan.pdf"]').click(), true)`);
        s.browser.waitFor(`!!document.querySelector('[data-slot="pdf-pages"] canvas')`);
      },
    });
    await s.shoot("02-chat-and-replies", "file-drop", {
      ...empty,
      prepare: () => {
        s.browser.js(dragFiles(false));
        s.browser.waitText("Drop up to 4 files");
      },
    });
    await s.shoot("02-chat-and-replies", "file-refused", {
      ...empty,
      prepare: () => {
        s.browser.js(dragFiles(true, true));
        s.browser.waitText("2 files weren't added");
        // The pointer on a Toast keeps it on the page.
        s.browser.js(
          `(document.querySelector("[data-sonner-toast]").dispatchEvent(new MouseEvent("mousemove", { bubbles: true })), true)`,
        );
      },
    });
  });

  it("saves the files of a sent message", async () => {
    const upload = (name: string, mime: ChatFile["mime"], body: Buffer) =>
      s.api.uploadChatFile(bot, { name, mime, size: body.length, data: body.toString("base64") });
    const photo = await upload(
      "duck.png",
      "image/png",
      readFileSync(join(import.meta.dirname, "../../../desktop/src-tauri/icons/128x128.png")),
    );
    const plan = await upload("launch-plan.pdf", "application/pdf", Buffer.from(PDF));
    const lost = await upload("old-notes.txt", "text/plain", Buffer.from("gone"));
    await s.api.removeChatFile(bot, lost.id);
    await s.ask(bot, withChatFiles("/identity", [photo, plan, lost]));
    await s.shoot("02-chat-and-replies", "sent-files", {
      path: chat(bot),
      ready: `${READY_FILES} === 2 && ${hasText("Not available")}`,
    });
    // A message with files and no text also has React and its reaction.
    await s.ask(bot, withChatFiles("", [photo, plan]));
    const question = (await s.api.listMessages(bot)).filter((m) => m.role === "user").at(-1)!;
    await s.api.setReaction(bot, question.id, "😀");
    await s.shoot("02-chat-and-replies", "files-reaction", {
      path: chat(bot),
      ready: `${READY_FILES} === 4 && !!document.querySelector('[data-slot="message-reactions"]')`,
    });
  });
});

describe("File Names", () => {
  const bot = "code-bot";
  const empty = { path: chat(bot), ready: `!!document.querySelector('[contenteditable="true"]')` };
  const openList = () => {
    s.browser.js(dragFiles(true));
    s.browser.waitFor(`${COMPOSER_READY} === 2`);
    s.browser.typeInComposer("Does @");
    s.browser.waitFor(`!!document.querySelector('[role="option"]')`);
  };

  it("saves the list of files, the removed name, and a sent name", async () => {
    await s.shoot("02-chat-and-replies", "file-name-menu", { ...empty, prepare: openList });
    await s.shoot("02-chat-and-replies", "file-name-removed", {
      ...empty,
      prepare: () => {
        openList();
        s.browser.press("ArrowDown");
        s.browser.press("Enter");
        s.browser.press("@");
        s.browser.waitFor(`!!document.querySelector('[role="option"]')`);
        s.browser.press("Enter");
        s.browser.waitFor(`document.querySelectorAll(".db-composer .db-mention").length === 2`);
        s.browser.js(`(document.querySelector('button[aria-label="Remove launch-plan.pdf"]').click(), true)`);
        s.browser.waitText("launch-plan.pdf removed");
        s.browser.js(
          `(document.querySelector("[data-sonner-toast]").dispatchEvent(new MouseEvent("mousemove", { bubbles: true })), true)`,
        );
      },
    });
    const body = Buffer.from(PDF);
    const upload = (name: string) =>
      s.api.uploadChatFile(bot, {
        name,
        mime: "application/pdf",
        size: body.length,
        data: body.toString("base64"),
      });
    const files = [
      await upload("contract-2025.pdf"),
      await upload("a very long name of a renewal contract, final.pdf"),
    ];
    const text = ["/identity Does ", files[0]!, " match ", files[1]!, " and the notes?"];
    await s.ask(bot, withFileNames(text, files));
    await s.shoot("02-chat-and-replies", "sent-file-names", {
      path: chat(bot),
      ready: `document.querySelectorAll("[data-file-name]").length === 2`,
    });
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

  it("saves an incoming email, and its full text", async () => {
    const bot = "research-bot";
    const settings = await s.api.updateEmailSettings({});
    const to = settings.addresses.find((a) => a.botSlug === bot)!.address;
    const raw = [
      `From: ${SAMPLE.user} <${SAMPLE.email}>`,
      `To: ${to}`,
      "Subject: Weekly report",
      "Message-ID: <chat-weekly-report@example.test>",
      `Date: ${new Date().toUTCString()}`,
      "Content-Type: text/plain; charset=utf-8",
      "",
      "Please send me the weekly report.",
      "",
      "I need the numbers for the three open tasks, and one line about the next step.",
      "The last report is here: https://example.test/reports/a-very-long-address-that-does-not-fit-on-one-line-of-a-phone",
      "",
      "Thank you,",
      SAMPLE.user,
      `/tool send_email ${JSON.stringify({ to: SAMPLE.email, subject: "Re: Weekly report", body: "Three tasks are open." })}`,
      "",
    ].join("\r\n");
    const res = await fetch(
      `${s.servers.webUrl}/cdn-cgi/local/email?${new URLSearchParams({ from: SAMPLE.email, to })}`,
      { method: "POST", headers: { "content-type": "message/rfc822" }, body: raw },
    );
    expect(res.ok).toBe(true);
    await until(async () => (await s.api.listApprovals(bot, "pending"))[0]);
    const card = { path: chat(bot), ready: `${button("Show email")} && ${button("Send")}` };
    await s.shoot("02-chat-and-replies", "incoming-email", card);
    await s.shoot("02-chat-and-replies", "incoming-email-text", {
      ...card,
      prepare: () => {
        s.browser.clickButton("Show email");
        s.browser.waitFor(`!!document.querySelector('[data-slot="file-preview"]')`);
      },
    });
  });

  it("saves a Report with its link on, the confirmation, and the link off", async () => {
    const bot = "code-bot";
    await s.send(bot, `/tool publish_report ${JSON.stringify({ title: "Project tool prices", markdown: "# Prices" })}`);
    const approval = await until(async () =>
      (await s.api.listApprovals(bot, "pending")).find((a) => a.toolName === "publish_report"),
    );
    await s.api.resolveApproval(bot, approval.id, { approved: true });
    const card = { path: chat(bot), ready: button("Turn off link") };
    await s.shoot("02-chat-and-replies", "report", card);
    await s.shoot("02-chat-and-replies", "report-turn-off-link", {
      ...card,
      prepare: () => {
        s.browser.clickButton("Turn off link");
        s.browser.waitText("People with the link can no longer open this Report.");
      },
    });
    const [report] = await s.api.listReports();
    await s.api.revokeReport(report!.id);
    await s.shoot("02-chat-and-replies", "report-link-off", { path: chat(bot), ready: hasText("The link is off.") });
  });

  // Last: this Run works for 60 seconds.
  it("saves a Bot that works, and has every picture", async () => {
    await s.send(COS, "/slowstep 60");
    await s.shoot("02-chat-and-replies", "working", {
      path: chat(COS),
      ready: `!!document.querySelector('button[aria-label="Stop"]')`,
    });
    await s.shoot("02-chat-and-replies", "work-panel", {
      path: `${chat(COS)}?panel=work`,
      ready: hasText("Working for"),
    });
    await s.shoot("02-chat-and-replies", "working-send-waits", {
      path: chat(COS),
      ready: `!!document.querySelector('button[aria-label="Stop"]')`,
      prepare: sendDuringUpload,
    });
    s.expectComplete();
  });
});

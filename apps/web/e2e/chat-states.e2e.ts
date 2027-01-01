import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import {
  keepsDraftAfterRefusal,
  keepsDraftOnStyleRollback,
  keepsPlaceAfterStop,
  sendsOnceAfterReconnect,
  showsErrorWithoutHistory,
  startsAboveTheComposer,
  type ChatStates,
} from "./chat-states";
import { Studio } from "./screens/studio";
import { startServers, type Servers } from "./servers";

/** The draft, the scroll position, and the reply stay in each state of a direct chat (#53). */

const COS = "chief-of-staff";

let servers: Servers;
let studio: Studio;
let t: ChatStates;

beforeAll(async () => {
  servers = await startServers({ webPort: 3161, emulatePort: 4161, fakePort: 4261 });
  studio = new Studio(servers, []);
  await studio.signUp();
  await studio.seedBots();
  await studio.ask("research-bot", "Hello");
  studio.signIn();
  const { browser, api } = studio;
  const go = (bot: string) => {
    // The router listens to `pushState`.
    browser.js(`(history.pushState({}, "", "/chat/${bot}"), true)`);
    browser.waitFor(
      `location.pathname === "/chat/${bot}" && !!document.querySelector('[contenteditable="true"]')`,
      60_000,
    );
  };
  t = { browser, api, bot: COS, other: "research-bot", go };
}, 240_000);

afterAll(() => {
  // This also stops the servers.
  if (studio) studio.close();
  else servers?.stop();
});

describe("chat states in Chrome", { timeout: 240_000 }, () => {
  it("starts a short chat directly above the Composer", () => startsAboveTheComposer(t));
  it("shows an error with Try again when the history does not load", () => showsErrorWithoutHistory(t, "code-bot"));
  it("keeps focus, the draft and the theme setting through style rollback", () => keepsDraftOnStyleRollback(t));
  it("keeps the draft after a refusal", () => keepsDraftAfterRefusal(t));
  it("sends a message one time after a lost connection", () => sendsOnceAfterReconnect(t));
  it("keeps the draft, the scroll position, and the part of the reply after Stop", () => keepsPlaceAfterStop(t));
});

it("keeps the visible message in place when turn details arrive five seconds later", () => {
  const b = t.browser;
  b.open(servers.webUrl + "/desk");
  b.waitFor("!!document.querySelector('button[aria-label=\"Filter Desk\"]')");
  b.js(`(() => {
    const load = window.fetch;
    window.fetch = async (...args) => {
      const url = String(args[0]?.url ?? args[0]);
      const answer = await load(...args);
      if (!url.includes("/api/bots/code-bot/")) return answer;
      const turns = url.includes("/turns");
      if (!turns && !url.includes("/messages")) return answer;
      const rows = Array.from({length: 24}, (_, i) => {
        const at = new Date(1700000000000 + i * 1000).toISOString();
        const base = {runId: "run_" + i, threadId: "main"};
        return turns ? {...base, origin:"user", status:"stopped", startedAt:at, endedAt:at}
          : {...base, id:"msg_" + i, role:"assistant", parts:[{type:"text",content:"Answer " + i}], createdAt:at};
      });
      if (turns) {
        window.waiting = true;
        await new Promise(resolve => setTimeout(resolve, 5000));
        window.waiting = false;
      }
      return Response.json(rows, {headers: {"x-duckbot-position": answer.headers.get("x-duckbot-position")}});
    };
    return true;
  })()`);
  t.go("code-bot");
  const list = "document.querySelector('[data-slot=\"message-scroller-viewport\"]')";
  const target =
    '[...document.querySelectorAll(\'[data-slot="chat-message"]\')].find(m => m.textContent.includes("Answer 8"))';
  b.waitFor(`window.waiting && !!${target}`);
  b.js(`(() => {
    const view = ${list};
    view.dispatchEvent(new WheelEvent("wheel", { deltaY: -300, bubbles: true }));
    view.scrollTop += ${target}.getBoundingClientRect().top - view.getBoundingClientRect().top + 2;
    return true;
  })()`);
  const top = b.js<number>(`${target}.getBoundingClientRect().top`);
  b.waitFor("!window.waiting && !!document.querySelector('[data-slot=\"worked-trace\"]')");
  const after = b.js<number>(
    `(async () => {await new Promise(resolve => setTimeout(resolve, 300));return ${target}.getBoundingClientRect().top})()`,
  );
  expect(Math.abs(after - top)).toBeLessThan(3);
}, 90_000);

it("keeps the reader in place across an older page, including a failed attempt", () => {
  const b = t.browser;
  const pictures = process.env["HISTORY_SHOTS"];
  function capture(state: string) {
    if (!pictures) return;
    for (const width of [390, 1440]) {
      b.resize(width, width === 390 ? 844 : 900);
      for (const dark of [true, false]) {
        b.js(
          `(async()=>{document.documentElement.classList.toggle("dark",${dark});await new Promise(r=>setTimeout(r,300));return true})()`,
        );
        b.screenshot(`${pictures}/${state}-${width}-${dark ? "dark" : "light"}.png`);
      }
    }
  }
  b.open(servers.webUrl + "/desk");
  b.waitFor("!!document.querySelector('button[aria-label=\"Filter Desk\"]')");
  b.js(`(()=>{
    const load=window.fetch;
    window.olderReads=0;window.pages=[];
    window.fetch=async (...args)=>{
      const url=new URL(args[0]?.url??args[0],location.href);
      const answer=await load(...args);
      if(!url.pathname.endsWith("/code-bot/messages"))return answer;
      const page=url.searchParams.get("page");
      window.pages.push(page);
      const latest=page==="latest";
      const around=page==="around:msg_25";
      if(!latest && !around && page!=="before:51")return Response.json([], {status:400});
      if(!latest && !around && ++window.olderReads===1){
        await new Promise(resolve=>window.finishRead=resolve);
        return Response.json({}, {status:503});
      }
      const rows=Array.from({length:50},(_,i)=>{
        const seq=i+(latest?51:1);
        return {id:"msg_"+seq,seq,threadId:"main",role:"user",hasOlder:latest && i===0,hasNewer:around && i===49,
          parts:[{type:"text",content:"Project note "+seq}],createdAt:new Date(1700000000000+seq*1000).toISOString()};
      });
      return Response.json(rows,{headers:{"x-duckbot-position":answer.headers.get("x-duckbot-position")}});
    };
    return true;
  })()`);
  t.go("code-bot");
  const view = "document.querySelector('main [data-slot=\"message-scroller-viewport\"]')";
  const anchor = `[...${view}.querySelectorAll('[data-slot="chat-message"]')].find(m=>m.textContent.includes("Project note 51"))`;
  b.waitFor(`${view}?.scrollTop>100 && !!${anchor}`);
  const before = b.js<number>(
    `(()=>{const v=${view};v.dispatchEvent(new WheelEvent("wheel",{deltaY:-500,bubbles:true}));v.scrollTop=0;return ${anchor}.getBoundingClientRect().top})()`,
  );
  b.waitFor("!!window.finishRead && !!document.querySelector('[aria-label=\"Loading messages\"]')");
  expect(Math.abs(b.js<number>(`${anchor}.getBoundingClientRect().top`) - before)).toBeLessThan(1);
  capture("loading");
  b.js("(window.finishRead(),true)");
  b.waitText("Couldn't load messages");
  capture("failed");
  expect(b.js("window.olderReads")).toBe(1);
  b.clickButton("Try again");
  b.waitFor(`${view}.textContent.includes("Start of chat")`);
  const after = b.js<number>(
    `(async()=>{await new Promise(r=>setTimeout(r,500));return ${anchor}.getBoundingClientRect().top})()`,
  );
  expect(Math.abs(after - before)).toBeLessThan(3);
  expect(b.js("window.olderReads")).toBe(2);
  expect(b.js(`${view}.querySelectorAll('[data-slot="chat-message"]').length`)).toBe(100);
  b.js(`(${view}.scrollTop=0,true)`);
  capture("start");
  b.js('(history.pushState({},"","/chat/code-bot?message=msg_25"),true)');
  b.waitText("Return to latest");
  b.waitFor(
    `[...${view}.querySelectorAll('[data-slot="chat-message"]')].some(m=>m.textContent.includes("Project note 25") && m.getBoundingClientRect().top>0 && m.getBoundingClientRect().bottom<innerHeight)`,
  );
  b.js("(async()=>{await new Promise(r=>setTimeout(r,700));return true})()");
  console.info(
    "Linked message",
    b.js(
      `(()=>{const v=${view};const m=[...v.querySelectorAll('[data-slot="chat-message"]')].find(m=>m.textContent.includes("Project note 25"));return [v.scrollTop,v.scrollHeight,m?.getBoundingClientRect().top,window.pages]})()`,
    ),
  );
  expect(b.js("window.pages.slice(window.pages.indexOf('around:msg_25'))")).toEqual(["around:msg_25"]);
  expect(
    b.js(
      `[...${view}.querySelectorAll('[data-slot="chat-message"]')].some(m=>m.textContent.includes("Project note 25") && m.getBoundingClientRect().top>0 && m.getBoundingClientRect().bottom<innerHeight)`,
    ),
  ).toBe(true);
  capture("return");
  b.clickButton("Return to latest");
  b.waitFor(
    `${view}.textContent.includes("Project note 100") && ${view}.scrollTop+${view}.clientHeight>=${view}.scrollHeight-48`,
  );
  // A short chat has no older page, so it needs no label.
  t.go("research-bot");
  b.waitFor(`${view}?.querySelectorAll('[data-slot="chat-message"]').length > 0`);
  expect(b.js(`${view}.textContent.includes("Start of chat")`)).toBe(false);
});

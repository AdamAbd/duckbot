import { ECHO_MODEL_ID, MODEL_KEY_BINDINGS } from "@duckbot/domain";
import { mkdirSync, writeFileSync } from "node:fs";
import type { ApiClient } from "@duckbot/data";
import { expect } from "vite-plus/test";
import type { Browser } from "./f1-browser";

export async function prepareLiveCall(api: ApiClient, email: string, password: string, key: string) {
  await api.signUpEmail({ name: "Alex Adams", email, password });
  const echo = { model: { vendor: "openai", model: ECHO_MODEL_ID }, effort: "low" } as const;
  await api.setModelSlots({ main: echo, background: echo, backup: null });
  await api.saveSecret({
    name: "OPENAI_API_KEY",
    kind: "model-key",
    vendor: "openai",
    binding: MODEL_KEY_BINDINGS.openai,
    value: key,
  });
  await api.applyOnboarding({ action: "skip" });
}

/** Both Surfaces run the installed WebRTC adapter. Only the peer and vendor endpoints are fake. */
export async function liveCall(
  b: Browser,
  api: ApiClient,
  chat: string,
  surface: "web" | "desktop",
  signIn?: () => void,
) {
  const model = { vendor: "openai", model: "gpt-realtime-2.1" } as const;
  await api.updateVendor("openai", {
    models: [
      { id: model.model, enabled: true },
      { id: "gpt-5-mini", enabled: true },
    ],
  });
  await api.setModelSlots({ ...(await api.getModelSlots()), advanced: { realtime: { model, voice: "marin" } } });
  await api.updatePolicy("chief-of-staff", { preset: "ask-for-changes" });
  signIn?.();
  const visit = (query = "") => {
    if (surface === "desktop") b.js("location.hash=" + JSON.stringify(chat.split("#")[1] + query));
    else b.open(chat + query);
  };
  const dir = process.env["CALL_SHOTS"];
  const shot = (state: string, focus?: string) => {
    if (!dir || (process.env["CALL_ONLY"] && !process.env["CALL_ONLY"].includes(state))) return;
    mkdirSync(dir, { recursive: true });
    for (const width of [1440, 390]) {
      b.resize(width, width === 1440 ? 900 : 844);
      for (const theme of ["light", "dark"] as const) {
        b.colorScheme(theme);
        b.waitFor(`document.documentElement.classList.contains("dark")===${theme === "dark"}`);
        b.js("new Promise(resolve=>setTimeout(()=>resolve(true),320))");
        if (focus)
          b.js(
            `[...document.querySelectorAll("button,span")].find(e=>__visible(e)&&e.textContent.trim()===${JSON.stringify(focus)})?.scrollIntoView({block:"center"})??true`,
          );
        const measures =
          b.js(`[...document.querySelectorAll("p,button,span,h2")].filter(e=>__visible(e)&&/^(Needs your Approval|Tap Approve or Deny|Connecting again…|The call stays open for a minute|Call ended|Read the words|Deny|Approve|Start|Not now)$/.test(e.textContent.trim())).map(e=>{
          const css=getComputedStyle(e),r=e.getBoundingClientRect(),range=document.createRange();range.selectNodeContents(e);
          return [e.textContent,r.width,r.height,range.getBoundingClientRect().width,css.fontSize,css.fontWeight,css.color,css.borderRadius,...[e.parentElement,e.parentElement.parentElement,e.parentElement.parentElement.parentElement].map(p=>{const s=getComputedStyle(p);return [p.offsetWidth,p.offsetHeight,s.padding,s.gap,s.borderRadius]})]
        })`);
        writeFileSync(`${dir}/${surface}-${width}-${theme}-${state}.json`, JSON.stringify(measures));
        b.screenshot(`${dir}/${surface}-${width}-${theme}-${state}.png`);
      }
    }
    b.resize(1440, 900);
    b.colorScheme("light");
  };
  if (dir && !process.env["CALL_ONLY"]) {
    for (const [query, state, wait] of [
      ["?settings=models&show=advanced&slot=realtime", "G43", "Marin"],
      ["?panel=profile&view=models", "J22", "Realtime model"],
      ["?settings=models&provider=openai", "provider", "Realtime"],
    ] as const) {
      visit(query);
      b.waitText(wait, 60000);
      shot(state, wait);
    }
  }
  visit();
  const wave = "document.querySelector('button[aria-label=\"Start a Live Call\"]')";
  b.waitFor("!!" + wave, 60000);
  shot("B56");
  b.js(`(()=>{
    const original=window.fetch.bind(window);
    window.fetch=async(input,init)=>{
      const url=String(input);
      if(url.endsWith("/live")&&init?.method==="POST"){
        if(${surface === "web"}){
          const response=await original(input,init);
          window.liveFields=Object.keys(await response.clone().json()).sort();
          return response;
        }
        return Response.json({model:"gpt-realtime-2.1",token:"ek_fake",expiresAt:Date.now()+300000,context:init.body?JSON.parse(init.body).words:undefined});
      }
      if(url.startsWith("https://api.openai.com/")){
        if(new Headers(init.headers).get("authorization")!=="Bearer ek_fake") throw Error("Unexpected credential");
        return new Response("answer");
      }
      return original(input,init);
    };
    window.RTCPeerConnection=class {
      iceGatheringState="complete";
      createDataChannel(){return window.channel={close(){},readyState:"open",send(s){window.sent=JSON.parse(s); if(window.sent.item?.type==="function_call_output")window.result=window.sent.item}}}
      addTrack(track){window.track=track}
      async createOffer(){return {sdp:"offer"}}
      async setLocalDescription(){}
      async setRemoteDescription(){window.join=()=>window.channel.onopen()}
      close(){window.closedPeer=true}
    };
    navigator.mediaDevices.getUserMedia=async()=>{const track={enabled:true,stop(){this.stopped=true}};return {getTracks:()=>[track],getAudioTracks:()=>[track]}};
    return true;
  })()`);
  b.clickButton("Start a Live Call");
  b.waitText("OpenAI gets the sound");
  shot("B57");
  b.clickButton("Not now");
  b.clickButton("Start a Live Call");
  b.clickButton("Start");
  // The fake vendor runs in this process. A synchronous browser wait blocks its HTTP response.
  await expect.poll(() => b.js<boolean>("!!window.join"), { timeout: 30000, interval: 350 }).toBe(true);
  if (surface === "web") expect(b.js("window.liveFields")).toEqual(["expiresAt", "model", "token"]);
  shot("B57B");
  b.js("window.join()??true");
  b.waitText("Listening");
  expect(b.js("JSON.stringify(window.sent)")).toContain("marin");
  shot("B58");
  const emit = (type: string, data: object = {}) =>
    b.js(`window.channel.onmessage({data:JSON.stringify(${JSON.stringify({ type, ...data })})})??true`);
  emit("conversation.item.input_audio_transcription.completed", { transcript: "Name a flower." });
  emit("response.created");
  b.waitText("Thinking…");
  shot("B59");
  emit("response.output_item.added", { item: { type: "message", id: "reply" } });
  emit("response.output_audio.delta");
  b.waitText("Speaking");
  shot("B60");
  emit("response.done", {
    response: { output: [{ type: "message", content: [{ type: "output_audio", transcript: "A daffodil." }] }] },
  });
  expect(b.js("JSON.stringify(window.sent)")).toContain("echo_send");
  emit("response.function_call_arguments.done", {
    call_id: "call_echo",
    name: "echo_send",
    arguments: JSON.stringify({ to: "sam@example.com", text: "Launch notes" }),
  });
  b.waitText("Tap Approve or Deny", 30000);
  for (let i = 0; i < 8; i++) emit("conversation.item.input_audio_transcription.completed", { transcript: "Yes." });
  b.waitText("sam@example.com");
  shot("B62");
  expect(b.js("!!window.result")).toBe(false);
  b.clickButton("Approve");
  b.waitFor("window.result?.call_id==='call_echo' && window.result.output.includes('sam@example.com')", 30000);
  b.clickButton("Mute");
  b.waitText("You are muted");
  expect(b.js("window.track.enabled")).toBe(false);
  shot("B61");
  b.clickButton("End call");
  b.waitFor("window.closedPeer && window.track.stopped");
  b.waitText("Read the words");
  shot("B64");
  b.clickButton("Read the words");
  b.waitText("A daffodil.");
  b.clickButton("Hide the words");
  b.js("Object.assign(window,{join:null,closedPeer:false})===window");
  b.clickButton("Start a Live Call");
  await expect.poll(() => b.js<boolean>("!!window.join"), { timeout: 30000, interval: 350 }).toBe(true);
  b.js("window.join()??true");
  b.waitText("Listening");
  emit("error", { error: { type: "invalid_request_error", message: "Invalid event" } });
  emit("conversation.item.input_audio_transcription.completed", { transcript: "The last words." });
  b.js("Object.assign(window,{join:null})===window");
  b.js("window.channel.onclose()??true");
  b.waitText("Connecting again…");
  b.waitFor("window.closedPeer && window.track.stopped");
  shot("B63");
  await expect.poll(() => b.js<boolean>("!!window.join"), { timeout: 30000, interval: 350 }).toBe(true);
  b.js("window.join()??true");
  b.waitText("Listening");
  expect(b.js("JSON.stringify(window.sent)")).toContain("The last words.");
  emit("conversation.item.input_audio_transcription.completed", { transcript: "Back on the call." });
  b.clickButton("End call");
  const twoCards =
    '[...document.querySelectorAll("button")].filter(e=>__visible(e)&&e.textContent.trim()==="Read the words").length===2';
  b.waitFor(twoCards, 30000);
  visit();
  b.waitFor(twoCards, 60000);
  b.clickButton("Read the words", { last: true });
  b.waitText("The last words.");
  b.waitText("Back on the call.");
  b.clickButton("Read the words");
  b.waitText("Name a flower.");
  b.waitText("A daffodil.");
}

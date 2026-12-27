import { SCROLL, STREAM_END } from "./data";
import { frameStats, type FrameStats } from "./stats";
import type { SurfaceDriver } from "./surface";

export type FrameTest = "Still page" | "Streamed reply" | "Scroll";
export interface FrameResult extends FrameStats {
  test: FrameTest;
  round: number;
  seconds: number;
  /** Real distance of the scroll in px. */
  moved?: number;
  /** Different text lengths of the reply on the screen, read four times each second. */
  textSteps?: number;
}

interface Sample {
  frames: number[];
  moved?: number;
  textSteps?: number;
}
/** Longer than each sample. */
const LIMIT_MS = 100_000;
const result = (test: FrameTest, round: number, sample: Sample): FrameResult => ({
  test,
  round,
  ...frameStats(sample.frames),
  seconds: Math.round((sample.frames.at(-1)! - sample.frames[0]!) / 100) / 10,
  ...(sample.moved === undefined ? {} : { moved: Math.round(sample.moved) }),
  ...(sample.textSteps === undefined ? {} : { textSteps: sample.textSteps }),
});

/** The page has no work here. This shows the noise of the machine. */
export async function stillPage(surface: SurfaceDriver, round: number): Promise<FrameResult> {
  const sample = await surface.js<Sample>(
    `new Promise((resolve) => {
    const frames = [];
    const next = (t) => {
      frames.push(t);
      if (t - frames[0] < 3000) requestAnimationFrame(next);
      else resolve({ frames });
    };
    requestAnimationFrame(next);
  })`,
    LIMIT_MS,
  );
  return result("Still page", round, sample);
}

/**
 * From the first sign of work to the complete reply. `send` starts the reply. `textSteps` counts the
 * different lengths of the text on the screen: 1 means that the full text appeared at one time.
 */
export async function streamedReply(
  surface: SurfaceDriver,
  round: number,
  send: () => Promise<unknown>,
): Promise<FrameResult> {
  const sampling = surface.js<Sample>(
    `new Promise((resolve, reject) => {
    const frames = [];
    const lengths = new Set();
    let from = 0;
    // The frame that shows the complete reply can still be open at the end. So record some more frames.
    let left = Infinity;
    const next = (t) => {
      frames.push(t);
      if (left-- > 0) return requestAnimationFrame(next);
      resolve({ frames: frames.filter((t) => t >= from), textSteps: lengths.size });
    };
    requestAnimationFrame(next);
    const finish = () => { left = 3; clearInterval(timer); clearTimeout(limit); };
    // Read only the last message, four times each second: the check must not change the result.
    const timer = setInterval(() => {
      const text = [...document.querySelectorAll('[data-slot="message-scroller-item"]')].at(-1)?.textContent ?? "";
      const working = text.startsWith("Working");
      const at = text.indexOf("Echo: Sample ${round}.");
      if (!from && (working || at >= 0)) from = performance.now();
      if (at < 0) return;
      lengths.add(text.length - at);
      if (working || !text.includes(${JSON.stringify(STREAM_END)})) return;
      finish();
    }, 250);
    const limit = setTimeout(() => { finish(); reject(new Error("The reply did not end")); }, 90000);
  })`,
    LIMIT_MS,
  );
  await Promise.all([sampling, send()]);
  return result("Streamed reply", round, await sampling);
}

/** Up from the newest message, then down again, at a fixed speed. */
export async function scroll(surface: SurfaceDriver, round: number): Promise<FrameResult> {
  const sample = await surface.js<Sample>(
    `new Promise((resolve) => {
    const view = document.querySelector('[data-slot="message-scroller-viewport"]');
    const frames = [];
    let position = view.scrollTop;
    let shown = position;
    let moved = 0;
    const next = (t) => {
      const last = frames.at(-1) ?? t;
      frames.push(t);
      const seconds = (t - frames[0]) / 1000;
      // The real position of the last frame, before this frame changes it.
      moved += Math.abs(view.scrollTop - shown);
      shown = view.scrollTop;
      if (seconds >= ${2 * SCROLL.seconds}) return resolve({ frames, moved });
      position += (seconds < ${SCROLL.seconds} ? -1 : 1) * ${SCROLL.speed} * ((t - last) / 1000);
      view.scrollTop = position;
      requestAnimationFrame(next);
    };
    requestAnimationFrame(next);
  })`,
    LIMIT_MS,
  );
  return result("Scroll", round, sample);
}

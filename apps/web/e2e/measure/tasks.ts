import type { MeasuredApp } from "./app";
import type { SurfaceDriver } from "./surface";

/**
 * The five tasks. The steps for a person are in docs/baseline/phase-3/measurements.md: keep them equal.
 */
export type TaskName = "Sign-in" | "Reply" | "Approval" | "Routine" | "Failed connection";

export interface TaskResult {
  task: TaskName;
  round: number;
  completed: boolean;
  /** Fields filled, messages sent, and controls selected. */
  actions: number;
  /** Actions that the application lost, so the script had to do them again. */
  retried: number;
  /** Error messages on the screen at the end. */
  errors: number;
  /** From the first action to the result. It includes the speed of the script, not of a person. */
  totalMs: number;
  /** The part of `totalMs` in which the script waited for the application. */
  waitMs: number;
  parts?: Record<string, number>;
  problem?: string;
}

export const COMPOSER = '[contenteditable="true"]';
const PATH = `(location.hash.startsWith("#/") ? location.hash.slice(1) : location.pathname)`;
const IDLE = `!document.querySelector('button[aria-label="Stop"]')`;
/** `textContent`: the browser does not lay out messages far above the screen. */
const count = (text: string) => `(document.body.textContent.split(${JSON.stringify(text)}).length - 1)`;
const has = (text: string) => `document.body.textContent.includes(${JSON.stringify(text)})`;
const control = (names: string[]) => `[...document.querySelectorAll("button, a")].find((e) =>
  e.getClientRects().length > 0 && !e.disabled && ${JSON.stringify(names)}.includes((e.getAttribute("aria-label") || e.textContent).trim()))`;

/** Wait until an expression is true. Returns the time of the first frame in which it is true. */
export async function until(surface: SurfaceDriver, expression: string, timeoutMs = 60_000): Promise<number> {
  const end = Date.now() + timeoutMs;
  let last = "";
  while (Date.now() < end) {
    try {
      const at = await surface.js<number>(`new Promise((resolve, reject) => {
        const end = Date.now() + 2000;
        const look = () => {
          try {
            if (${expression}) return resolve(Date.now());
            if (Date.now() > end) return resolve(0);
            requestAnimationFrame(look);
          } catch (error) { reject(error); }
        };
        look();
      })`);
      if (at > 0) return at;
      last = "";
    } catch (error) {
      // The page changed during the wait.
      last = (error as Error).message;
      await new Promise((r) => setTimeout(r, 20));
    }
  }
  const text = await surface.js<string>("document.body.innerText.slice(-800)").catch(() => "");
  throw new Error(`Timed out waiting for ${expression}${last ? ` (${last})` : ""}\n${text}`);
}

class Attempt {
  actions = 0;
  retried = 0;
  waitMs = 0;
  readonly parts: Record<string, number> = {};
  readonly start = Date.now();
  end = this.start;
  constructor(readonly surface: SurfaceDriver) {}

  async type(selector: string, text: string): Promise<void> {
    this.actions++;
    const kept = `(() => { const e = document.querySelector(${JSON.stringify(selector)}); return (e.value ?? e.textContent) === ${JSON.stringify(text)}; })()`;
    for (let i = 0; i < 3; i++) {
      await this.surface.type(selector, text);
      if (await this.surface.js<boolean>(kept)) return;
      this.retried++;
      await this.surface.js(
        `(document.querySelector(${JSON.stringify(selector)}).focus(), document.execCommand("selectAll"), document.execCommand("delete"))`,
      );
    }
    throw new Error(`The text did not stay in ${selector}`);
  }

  async select(...names: string[]): Promise<void> {
    this.actions++;
    if (!(await this.surface.js<boolean>(`(() => { const e = ${control(names)}; e?.click(); return !!e; })()`))) {
      throw new Error(`No control with the name ${names.join(" or ")}`);
    }
  }

  async send(text: string): Promise<void> {
    await this.type(COMPOSER, text);
    this.actions++;
    await this.surface.enter();
  }

  async see(expression: string, part?: string): Promise<void> {
    const from = Date.now();
    this.end = await until(this.surface, expression);
    const ms = Math.max(0, this.end - from);
    this.waitMs += ms;
    if (part) this.parts[part] = ms;
  }
}

export interface User {
  email: string;
  password: string;
}

/** Show the start screen of a task. This time is not in the result. */
async function prepare(surface: SurfaceDriver, task: TaskName): Promise<void> {
  if (task === "Sign-in") {
    await surface.signOut();
    await until(surface, `!!document.querySelector("input[type=password]") && !!${control(["Sign in"])}`);
  } else {
    await surface.go("/chat/chief-of-staff");
    await until(surface, `${PATH} === "/chat/chief-of-staff" && !!document.querySelector('${COMPOSER}') && ${IDLE}`);
  }
  // The page must be ready for input: a key during the first load can get lost.
  await new Promise((r) => setTimeout(r, 1_000));
}

const STEPS: Record<TaskName, (a: Attempt, round: number, app: MeasuredApp, user: User) => Promise<void>> = {
  async "Sign-in"(a, _round, _app, user) {
    await a.type("input[type=email]", user.email);
    await a.type("input[type=password]", user.password);
    await a.select("Sign in");
    await a.see(`${PATH}.startsWith("/chat/") && !!document.querySelector('${COMPOSER}')`);
  },
  async Reply(a, round) {
    await a.send(`Hello from round ${round}`);
    await a.see(`${has(`Echo: Hello from round ${round}`)} && ${IDLE}`);
  },
  async Approval(a, round) {
    const before = await a.surface.js<number>(count("You approved ·"));
    const done = await a.surface.js<number>(count("Done:"));
    await a.send(`/send dana@example.com Launch note ${round}`);
    await a.see(`!!${control(["Approve"])}`, "Request shows");
    await a.select("Approve");
    await a.see(`${count("You approved ·")} > ${before} && ${count("Done:")} > ${done} && ${IDLE}`, "Result shows");
  },
  async Routine(a, round) {
    const title = `Morning brief ${round}`;
    const before = await a.surface.js<number>(count("Done:"));
    const input = { title, prompt: "Write my morning brief", schedule: "0 7 * * *" };
    // The baseline creates the Routine immediately. Later versions ask the User first.
    const ask = control(["Approve", "Create routine"]);
    await a.send(`/tool create_routine ${JSON.stringify(input)}`);
    await a.see(`!!${ask} || (${count("Done:")} > ${before} && ${IDLE})`);
    if (await a.surface.js<boolean>(`!!${ask}`)) {
      await a.select("Approve", "Create routine");
      await a.see(`!${ask} && ${IDLE}`);
    }
    await a.select("Routines");
    // The chat contains the title too, and the path changes before the page.
    await a.see(`${PATH} === "/routines" && !document.querySelector('${COMPOSER}') && ${has(title)}`);
  },
  async "Failed connection"(a, round, app) {
    const notice = has("Connection lost");
    app.cut();
    try {
      await a.see(notice, "Notice shows");
    } finally {
      app.restore();
    }
    await a.see(`!${notice}`, "Connection returns");
    await a.send(`Back in round ${round}`);
    await a.see(`${has(`Echo: Back in round ${round}`)} && ${IDLE}`);
  },
};
export const TASKS = Object.keys(STEPS) as TaskName[];

export async function runTask(
  surface: SurfaceDriver,
  app: MeasuredApp,
  user: User,
  task: TaskName,
  round: number,
): Promise<TaskResult> {
  await prepare(surface, task);
  const a = new Attempt(surface);
  let problem: string | undefined;
  try {
    await STEPS[task](a, round, app, user);
  } catch (error) {
    problem = (error as Error).message;
    a.end = Date.now();
  }
  const errors = await surface.js<number>(
    `[...document.querySelectorAll('[data-sonner-toast][data-type="error"], [role="alert"]')].filter((e) => e.getClientRects().length > 0 && e.textContent.trim()).length`,
  );
  return {
    task,
    round,
    completed: problem === undefined,
    actions: a.actions,
    retried: a.retried,
    errors,
    totalMs: a.end - a.start,
    waitMs: a.waitMs,
    ...(Object.keys(a.parts).length > 0 ? { parts: a.parts } : {}),
    ...(problem ? { problem } : {}),
  };
}

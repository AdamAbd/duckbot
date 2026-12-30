import { logEvent } from "./log";

/** SDK handlers can log a thrown value before the caller sees it. Keep retries and discard the value. */
export function failEvent(event: string): never {
  logEvent("error", event);
  throw new Error("Server operation failed");
}

type Methods<T, Async extends boolean> = {
  [K in keyof T]: T[K] extends (...args: never[]) => infer R
    ? (R extends Promise<unknown> ? true : false) extends Async
      ? K
      : never
    : never;
}[keyof T];

/**
 * Guard only platform events. RPC calls must retain their application errors.
 * Keep the async signature that Agents checks before dispatch on a cold start.
 */
export function guardEvents<T>(object: string, prototype: T, hooks: Methods<T, false>[], events: Methods<T, true>[]) {
  for (const key of hooks) {
    const hook = prototype[key] as (this: T, ...args: unknown[]) => unknown;
    Object.defineProperty(prototype, key, {
      value: function (this: T, ...args: unknown[]) {
        try {
          return hook.apply(this, args);
        } catch {
          failEvent(`${object}.${String(key)}`);
        }
      },
    });
  }
  for (const key of events) {
    const event = prototype[key] as (this: T, ...args: unknown[]) => Promise<unknown>;
    Object.defineProperty(prototype, key, {
      value: async function (this: T, ...args: unknown[]) {
        try {
          return await event.apply(this, args);
        } catch {
          failEvent(`${object}.${String(key)}`);
        }
      },
    });
  }
}

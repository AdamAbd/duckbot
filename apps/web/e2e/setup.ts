import { afterAll, afterEach } from "vite-plus/test";
import { lastServerLogs, stopAllProcessGroups } from "./servers";

// `fetch failed` does not say which server closed the connection, or if that server is still there.
// The message has no query, header, or body of the request.
const send = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  // A browser command (`execFileSync`) blocks this process, and the server can close an idle connection during
  // that time. Let Node read the close first, or the request goes to a closed connection (`other side closed`).
  await new Promise((resolve) => setTimeout(resolve, 10));
  try {
    return await send(input, init);
  } catch (error) {
    const url = new URL(input instanceof Request ? input.url : input);
    if (!(error instanceof TypeError) || !["localhost", "127.0.0.1"].includes(url.hostname)) throw error;
    const again = await send(url.origin, { method: "HEAD" }).then(
      (res) => `answers ${res.status}`,
      ({ cause, message }: Error) => `gives no answer (${cause instanceof Error ? cause.message : message})`,
    );
    const what = `${init?.method ?? "GET"} ${url.origin}${url.pathname}`;
    throw new TypeError(`${error.message}: ${what}. The server now ${again}.\n${lastServerLogs()}`, {
      cause: error.cause,
    });
  }
};

// A browser test that waits too long does not say what the server did.
afterEach(({ task }) => {
  if (task.result?.state === "fail") console.error(`Server logs after "${task.name}":\n${lastServerLogs()}`);
});

// After each E2E file: stop every server process group it started, even when its `beforeAll`
// timed out before `startServers` returned (D15: a leaked `emulate` outlived the run).
afterAll(() => stopAllProcessGroups());

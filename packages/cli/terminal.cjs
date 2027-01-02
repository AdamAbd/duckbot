const { checkAccount } = require("./account.cjs");

// Raw mode disables echo and signal handling. Discard pasted text after Enter.
function ask(input, write, prompt, hidden, signal) {
  return new Promise((resolve) => {
    let line = "";
    function finish(answer = null) {
      signal.removeEventListener("abort", cancel);
      input.pause();
      input.off("data", read);
      input.off("end", cancel);
      input.off("error", cancel);
      input.setRawMode(false);
      write("\n");
      resolve(answer);
    }
    function cancel() {
      finish();
    }
    function read(chunk) {
      for (const char of chunk.toString()) {
        if (char === "\x03" || char === "\x04") return cancel();
        if (char === "\r" || char === "\n") return finish(line);
        if (char === "\b" || char === "\x7f") {
          if (!hidden && line) write("\b \b");
          line = line.slice(0, -1);
        } else {
          if (!/^[ -~]$/.test(char) || line.length >= 512) return cancel();
          line += char;
          if (!hidden) write(char);
        }
      }
    }
    if (signal.aborted) return resolve(null);
    signal.addEventListener("abort", cancel, { once: true });
    input.setRawMode(true);
    input.on("data", read);
    input.once("end", cancel);
    input.once("error", cancel);
    write(prompt);
    input.resume();
  });
}

async function startCheck(signature, terminal, release, mode) {
  const { input, output, ci, request } = terminal ?? {
    input: process.stdin,
    output: process.stdout,
    ci: process.env.CI,
    request: fetch,
  };
  const write = (text) => output.write(text);
  write(signature + "\n");
  if (!input.isTTY || !output.isTTY || ci) {
    return { error: "Use an interactive terminal. Nothing was changed." };
  }
  const cancellation = new AbortController();
  const cancel = () => cancellation.abort();
  process.on("SIGINT", cancel);
  try {
    return await checkAccount({
      cancelled: cancellation.signal,
      ask: (prompt, hidden = false, signal = cancellation.signal) => ask(input, write, prompt, hidden, signal),
      write,
      request,
      home: terminal?.home,
      release,
      mode,
    });
  } catch {
    return { error: "Cannot read terminal input. Nothing was changed." };
  } finally {
    process.off("SIGINT", cancel);
    input.pause();
    if (input.isRaw) input.setRawMode(false);
  }
}

module.exports = { startCheck };

/** The fixed data of the measurement. Do not change it: M24 compares its numbers with the baseline. */

/** Each task and each frame test runs this many times on each Surface. */
export const REPEATS = 5;
export const WINDOW = { width: 1440, height: 900 };
/** One exchange is a User message and the Bot reply that repeats it. */
export const LONG_CHAT_EXCHANGES = 40;
/** Scroll speed in px for each second, and the seconds in each direction. */
export const SCROLL = { speed: 3000, seconds: 4 };
export const STREAM_END = "End of the sample reply.";

const SECTION = [
  "The team compared three project tools. Each tool has a free plan, but the limits are different.",
  "",
  "## Prices",
  "",
  "- **Tool A** costs 8 dollars for each person. It includes `10 GB` of files.",
  "- **Tool B** costs 12 dollars for each person. It includes [reports](https://example.test/reports).",
  "- **Tool C** costs 15 dollars for each person. It includes a time sheet.",
  "",
  "| Tool | Price | Files |",
  "| --- | --- | --- |",
  "| Tool A | 8 | 10 GB |",
  "| Tool B | 12 | 50 GB |",
  "| Tool C | 15 | 100 GB |",
  "",
  "```ts",
  "const total = people.length * price;",
  "console.log(`Total: ${total} dollars`);",
  "```",
  "",
  "Tool B is the best choice for a team of ten persons. The price stays the same for one year.",
].join("\n");

/** About 800 characters of Markdown. */
export const exchange = (n: number) => `Note ${n}. ${SECTION}`;
/** About 8,000 characters of Markdown. The Echo Model sends 4 characters each 2.5 ms, or slower. */
export const longReply = (n: number) =>
  `Sample ${n}. ${Array.from({ length: 10 }, () => SECTION).join("\n\n")}\n\n${STREAM_END}`;

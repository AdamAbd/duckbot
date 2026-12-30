import { expect, it } from "vite-plus/test";
import { availableCapabilities, ComputerCapabilities } from "./capabilities";

const none = { screenView: false, screenInput: false, terminal: false, runOutput: false };
const all = { screenView: true, screenInput: true, terminal: true, runOutput: true };

it.each(Object.keys(all))("keeps %s independent of the other functions", (name) => {
  const one = ComputerCapabilities.parse({ [name]: true });
  expect(availableCapabilities(one)).toEqual({ ...none, [name]: true });
  expect(availableCapabilities(all, name)).toEqual({ ...all, [name]: false });
});

it("defaults to no support and handles multiple operator switches", () => {
  expect(availableCapabilities()).toEqual(none);
  expect(availableCapabilities(all, "terminal, screenView")).toEqual({ ...all, terminal: false, screenView: false });
});

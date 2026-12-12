import { describe, expect, it } from "vite-plus/test";
import { CreateGroupInput, parseLabels, UpdateChannelInput } from "./collaboration";
import { UpdateLongTermInput } from "./memory";
import {
  delegationRefusal,
  MAX_DELEGATION_HOPS,
  NewBotInput,
  parseGroupRouting,
  parseMentions,
  UpdateBotInput,
} from "./team";

const bots = [
  { id: "b1", slug: "chief-of-staff", name: "Chief of Staff" },
  { id: "b2", slug: "research-bot", name: "Research Bot" },
  { id: "b3", slug: "code-bot", name: "Code Bot" },
];

describe("parseMentions", () => {
  it("finds @slug and @Name, in first-mention order, without duplicates", () => {
    expect(parseMentions("@research-bot and @Chief of Staff, then @research-bot", bots)).toEqual(["b2", "b1"]);
    expect(parseMentions("ask @CODE-BOT.", bots)).toEqual(["b3"]);
  });
  it("matches whole words only and ignores e-mail addresses", () => {
    expect(parseMentions("@code-botanist", bots)).toEqual([]);
    expect(parseMentions("no mentions here", bots)).toEqual([]);
  });
});

describe("delegationRefusal (hop limit and loop guard)", () => {
  it("allows a first and second hop, refuses a third", () => {
    expect(delegationRefusal({ fromBotId: "a", toBotId: "b", chain: [], delegationsThisTurn: 0 })).toBeNull();
    expect(delegationRefusal({ fromBotId: "b", toBotId: "c", chain: ["a"], delegationsThisTurn: 0 })).toBeNull();
    expect(delegationRefusal({ fromBotId: "c", toBotId: "d", chain: ["a", "b"], delegationsThisTurn: 0 })).toBe(
      "hop-limit",
    );
    expect(MAX_DELEGATION_HOPS).toBe(2);
  });
  it("refuses self, loops, and too many handoffs in one turn", () => {
    expect(delegationRefusal({ fromBotId: "a", toBotId: "a", chain: [], delegationsThisTurn: 0 })).toBe("self");
    expect(delegationRefusal({ fromBotId: "b", toBotId: "a", chain: ["a"], delegationsThisTurn: 0 })).toBe("loop");
    expect(delegationRefusal({ fromBotId: "a", toBotId: "b", chain: [], delegationsThisTurn: 3 })).toBe("turn-limit");
  });
});

describe("Group routing answer", () => {
  it("keeps known slugs only", () => {
    expect(parseGroupRouting('Sure: ["research-bot","nope"]', ["research-bot", "code-bot"])).toEqual(["research-bot"]);
    expect(parseGroupRouting("no json", ["research-bot"])).toBeNull();
    expect(parseGroupRouting('["nope"]', ["research-bot"])).toBeNull();
  });
});

describe("M5/M6 inputs", () => {
  it("parses key=value Thread labels and drops bad tokens", () => {
    expect(parseLabels("status=open owner=research-bot Bad=x =y")).toEqual({ status: "open", owner: "research-bot" });
  });
  it("validates new Bots, edits, Groups and Channels", () => {
    expect(NewBotInput.parse({ name: "Writer Bot" }).name).toBe("Writer Bot");
    expect(() => UpdateBotInput.parse({})).toThrow();
    expect(() => CreateGroupInput.parse({ name: "Solo", bots: ["chief-of-staff"] })).toThrow();
    expect(CreateGroupInput.parse({ name: "Launch team", bots: ["chief-of-staff", "research-bot"] }).name).toBe(
      "Launch team",
    );
    expect(() => UpdateChannelInput.parse({})).toThrow();
    expect(UpdateLongTermInput.parse({ shared: true })).toEqual({ shared: true });
    expect(() => UpdateLongTermInput.parse({})).toThrow();
  });
});

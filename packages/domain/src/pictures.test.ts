import { expect, it } from "vite-plus/test";
import { AdvancedModels, ModelSlots, withAdvancedChanges, type ModelVendor } from "./brain";
import { GroupMessage } from "./collaboration";
import { MODEL_CATALOG, modelType } from "./model-catalog";
import { fixedPictureOptions, pictureOptionsInUse, shapeSides, type PictureView } from "./pictures";
import { TurnState } from "./work";

const options = (vendor: ModelVendor, model: string) => fixedPictureOptions({ vendor, model });

it.each([
  ["openai", "gpt-image-2.6-sunburst", "low medium high xhigh max", "1:1 3:2 2:3"],
  ["openai", "gpt-image-2", "low medium high", "1:1 3:2 2:3"],
  ["openai", "gpt-image-2-2026-04-21", "low medium high", "1:1 3:2 2:3"],
  ["google", "gemini-3-pro-image", "1K 2K 4K", "1:1 2:3 3:2 3:4 4:3 4:5 5:4 9:16 16:9 21:9"],
  ["google", "gemini-3.1-flash-lite-image", "", "1:1 2:3 3:2 3:4 4:3 4:5 5:4 9:16 16:9 21:9 1:4 4:1 1:8 8:1"],
  // A Model that Duck Bot does not know has no choice, and still works.
  ["openai", "gpt-image-9", "", ""],
] as const)("has the options of %s %s", (vendor, model, quality, shape) => {
  expect(options(vendor, model)).toEqual({
    quality: quality ? quality.split(" ") : [],
    shape: shape ? shape.split(" ") : [],
  });
});

it("leaves the options of OpenRouter to its list", () => {
  expect(options("openrouter", "openai/gpt-image-2")).toBeNull();
});

it("knows the options of each Image Model that Duck Bot lists, and lists none that stopped", () => {
  const listed = Object.keys(MODEL_CATALOG)
    .map((key) => ({ vendor: key.split("/")[0] as ModelVendor, model: key.slice(key.indexOf("/") + 1) }))
    .filter((ref) => modelType(ref) === "image");
  expect(listed.length).toBeGreaterThan(5);
  for (const ref of listed) expect(fixedPictureOptions(ref)?.shape, ref.model).not.toEqual([]);
  expect(listed.map((r) => r.model)).not.toContain("gpt-image-1");
});

it("sends only the saved options that the Model has", () => {
  const model = options("openai", "gpt-image-2")!;
  expect(pictureOptionsInUse(model, { quality: "high", shape: "3:2" })).toEqual({ quality: "high", shape: "3:2" });
  expect(pictureOptionsInUse(model, { quality: "2K", shape: "21:9" })).toEqual({});
  expect(pictureOptionsInUse(model, {})).toEqual({});
});

it("reads the sides of a shape", () => {
  expect(shapeSides("3:2")).toEqual({ width: 300, height: 200 });
  expect(shapeSides("2.35:1")).toEqual({ width: 235, height: 100 });
  for (const shape of [undefined, "auto", "0:1", "2K"]) expect(shapeSides(shape)).toBeNull();
});

const image = { model: { vendor: "openai", model: "gpt-image-2" }, quality: "high", shape: "3:2" } as const;

it("keeps the quality and the shape when an older app saves its settings", () => {
  const saved = AdvancedModels.parse({ image });
  // The older app does not know the slot, so it is not in the request.
  expect(withAdvancedChanges(saved, { speech: null })).toEqual({ image, speech: null });
  expect(withAdvancedChanges(saved, undefined)).toEqual({ image });
});

it("reads an option that a newer app saved, and settings without options", () => {
  const slots = { main: null, background: null, backup: null };
  const newer = { ...slots, advanced: { image: { ...image, quality: "16K", shape: "32:9" } } };
  expect(ModelSlots.parse(newer)).toEqual(newer);
  const plain = { ...slots, advanced: { image: { model: image.model } } };
  expect(ModelSlots.parse(plain)).toEqual(plain);
});

it("does not lose a message or a Turn because of a picture that it cannot read", () => {
  const picture: PictureView = {
    id: "pic_1",
    state: "making",
    width: 300,
    height: 200,
    vendor: "openai",
    edit: false,
    message: null,
    attempt: 1,
  };
  const message = {
    id: "msg_1",
    groupId: "grp_1",
    author: { kind: "bot", botId: "bot_1" },
    text: "Here it is.",
    kind: "normal",
    createdAt: "2026-12-29T00:00:00.000Z",
  };
  expect(GroupMessage.parse({ ...message, pictures: [picture] }).pictures).toEqual([picture]);
  const unknown = [{ ...picture, state: "painting" }];
  expect(GroupMessage.parse({ ...message, pictures: unknown })).toMatchObject({ text: "Here it is." });
  const turn = {
    runId: "run_1",
    threadId: "main",
    origin: "user",
    status: "done",
    startedAt: "2026-12-29T00:00:00.000Z",
  };
  expect(TurnState.parse({ ...turn, pictures: [picture] }).pictures).toEqual([picture]);
  expect(TurnState.parse({ ...turn, pictures: unknown }).pictures).toBeUndefined();
});

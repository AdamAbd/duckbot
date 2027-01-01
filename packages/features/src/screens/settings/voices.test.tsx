// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vite-plus/test";
import { VoiceList } from "./voices";

vi.mock("@duckbot/ui", async (original) => ({
  ...(await original<typeof import("@duckbot/ui")>()),
  PLATFORM: "native",
}));
vi.mock("@duckbot/data", async (original) => ({
  ...(await original<typeof import("@duckbot/data")>()),
  useSpeechVoices: () => ({}),
}));

afterEach(cleanup);

it("keeps all saved voice choices inside the phone drawer scroll area", () => {
  render(
    <VoiceList
      choice={{ model: { vendor: "openai", model: "gpt-4o-mini-tts" }, voice: "coral" }}
      itemClass="min-h-11"
      onChange={vi.fn()}
    />,
  );
  expect(screen.getByText("Coral")).toBeTruthy();
  expect(screen.getByLabelText("Voice").className).not.toContain("max-h-64");
});

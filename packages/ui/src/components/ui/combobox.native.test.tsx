// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vite-plus/test";

vi.mock("react-native", () => import("../../test/rn-mock.native"));
vi.mock("uniwind", () => import("../../test/native-mocks").then((m) => m.uniwind));
vi.mock("lucide-react-native", () => import("../../test/native-mocks").then((m) => m.lucide));
vi.mock("react-native-svg", () => import("../../test/native-mocks").then((m) => m.svg));
vi.mock("react-native-safe-area-context", () => import("../../test/native-mocks").then((m) => m.safeArea));

const c = await import("./combobox.native");
afterEach(cleanup);

it("searches inside the list with its own filter, and closes after a choice", async () => {
  const onValueChange = vi.fn();
  render(
    <c.Combobox
      items={["Asia/Tokyo", "Asia/Jakarta"]}
      value="Asia/Jakarta"
      filter={(item, query) => item === "Asia/Tokyo" || query === ""}
      onValueChange={onValueChange}
    >
      <c.ComboboxTrigger aria-label="Time zone">Jakarta</c.ComboboxTrigger>
      <c.ComboboxContent drawerTitle="Time zone" className="w-70">
        <c.ComboboxInput placeholder="Search a city" showTrigger={false} />
        <c.ComboboxList>
          {
            ((zone: string) => (
              <c.ComboboxItem key={zone} value={zone}>
                {zone}
              </c.ComboboxItem>
            )) as never
          }
        </c.ComboboxList>
      </c.ComboboxContent>
    </c.Combobox>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Time zone" }));
  const search = await screen.findByPlaceholderText("Search a city");
  expect(screen.getByRole("heading", { name: "Time zone" })).toBeTruthy();
  expect(
    screen.getByText("Asia/Jakarta").compareDocumentPosition(search) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  fireEvent.change(search, { target: { value: "osaka" } });
  expect(screen.queryByText("Asia/Jakarta")).toBeNull();
  fireEvent.click(screen.getByText("Asia/Tokyo"));
  expect(onValueChange).toHaveBeenCalledWith("Asia/Tokyo");
  expect(screen.queryByPlaceholderText("Search a city")).toBeNull();
});

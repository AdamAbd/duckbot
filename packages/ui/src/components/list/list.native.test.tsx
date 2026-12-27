// @vitest-environment jsdom
import { vi } from "vite-plus/test";
import { sharedPartsSuite, type SharedParts } from "../../test/shared-parts";

vi.mock("react-native", () => import("../../test/rn-mock.native"));
vi.mock("uniwind", () => import("../../test/native-mocks").then((m) => m.uniwind));
vi.mock("lucide-react-native", () => import("../../test/native-mocks").then((m) => m.lucide));
vi.mock("react-native-svg", () => import("../../test/native-mocks").then((m) => m.svg));
vi.mock("react-native-safe-area-context", () => import("../../test/native-mocks").then((m) => m.safeArea));
// The ES modules of these do not load in Node.
vi.mock("@rn-primitives/checkbox", () => ({}));
vi.mock("@rn-primitives/radio-group", () => ({}));
vi.mock("@rn-primitives/separator", () => ({ Root: () => null }));

sharedPartsSuite("native", {
  ...(await import("./list.native")),
  ...(await import("../card/thread-card.native")),
  ...(await import("../chat/chat-cards.native")),
  ...(await import("../desk/desk-card.native")),
  ...(await import("../page/action-bar.native")),
  ...(await import("../page/detail-header.native")),
  ...(await import("../page/filter-menu.native")),
  ...(await import("../page/inline-empty.native")),
  ...(await import("../page/page.native")),
  ...(await import("../ui/alert.native")),
  ...(await import("../ui/card.native")),
  ...(await import("../ui/count-badge.native")),
} as unknown as SharedParts);

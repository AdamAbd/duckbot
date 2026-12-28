import { expect, it } from "vite-plus/test";
import { toolGroups, toolsFile } from "./update-app-tools.ts";

const tool = (slug: string, name = slug) => ({ slug, name });

it("puts the tools of an App in groups by Action Class, and does not guess", () => {
  expect(
    toolGroups(
      [
        tool("ACME_ABORT_JOB", "Abort job"),
        tool("ACME_SEND_NOTE", "Send note"),
        tool("ACME_GET_A", "Get A (Deprecated)"),
        tool("ACME_GET_B", "Get B"),
        tool("ACME_LIST_C", "List C"),
        tool("ACME_LIST_D", "List D"),
        tool("ACME_LIST_E", "List E"),
      ],
      "acme",
    ),
  ).toEqual([
    { actionClass: "read", count: 5, examples: ["Get B", "List C", "List D"] },
    { actionClass: "send", count: 1, examples: ["Send note"] },
    { actionClass: null, count: 1, examples: ["Abort job"] },
  ]);
});

it("shows the two tools of #187 with their class, not under Read", () => {
  const list = [
    { slug: "stripe", tools: [tool("STRIPE_DELETEV1_SUBSCRIPTIONS_LIST_SUBSCRIPTIONS", "Cancel subscription")] },
    { slug: "googlebigquery", tools: [tool("GOOGLEBIGQUERY_APPROVE_QUERY_TEMPLATE", "Approve Query Template")] },
  ];
  const file = toolsFile(["stripe", "googlebigquery"], list, "2026-12-28", "a list");
  expect(file).toContain('"stripe": [["destructive",1,["Cancel subscription"]]]');
  expect(file).toContain('"googlebigquery": [[null,1,["Approve Query Template"]]]');
});

it("has only the Apps of the catalog, and no App without tools", () => {
  const list = [
    { slug: "Acme", tools: [tool("ACME_GET_B", "Get B")] },
    { slug: "other", tools: [tool("X_GET")] },
    { slug: "empty" },
  ];
  const file = toolsFile(["acme", "empty", "unknown"], list, "2026-12-28", "a list");
  expect(file).toContain('  "acme": [["read",1,["Get B"]]],');
  expect(file).not.toMatch(/other|empty|unknown/);
});

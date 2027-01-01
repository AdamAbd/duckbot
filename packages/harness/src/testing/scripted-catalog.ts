import { fakeText } from "@tanstack/ai/testing";
import { testExample, type Example } from "../hub/catalog-test";

export function scriptedCatalogTest(instructions: string, example: Example) {
  const answers: Record<string, string> = {
    "What needs me today?": "Approve Dana's contract renewal by noon. The newsletter can wait.",
    "Draft a reply to Dana": "Hi Dana, can we meet on Tuesday at 10?",
    "What can break in this pull request?": "In price.ts line 8, count can be zero. Guard the division.",
    "Which test should I add?": "Pass an empty list and check that first returns None.",
    "Which source gives the final count?": "City Office reports 84 visits in Final count at https://city.test/final.",
    "Do the reports agree on the opening date?": "No. Port Office says 12 May. City News says 13 May.",
  };
  const adapter = fakeText();
  adapter.setResponses([{ text: answers[example.question] ?? "Test answer" }]);
  return testExample(adapter, instructions, example, []);
}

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
    "What did we agree with Mina?": "On Monday Mina confirmed 12 desks.",
    "What should I ask Lee today?": "Ask Lee for the delivery date. The price is confirmed.",
    "When can I take two days off?": "You have 7 and 8 May free.",
    "Can I reach the station in time?": "No. You arrive at 14:30, ten minutes after departure.",
    "How can I repeat the save error?":
      "Use a blank title and select Save. The report says Save fails. These steps are unverified.",
    "What is missing from this bug report?": "Ask for the browser version.",
    "What shipped this week?": "CSV export shipped in pull request 12.",
    "Which fix belongs in the notes?": "Pull request 21 fixed duplicate alerts.",
    "Which invoice is due first?": "A17 is due first on 3 June.",
    "Did I get the same invoice twice?": "Pine invoice B24 appears twice. Count USD 45 once.",
    "Which dinner fits tonight?": "Bean tacos take 20 minutes and fit your free time.",
    "How many carrots should I buy?": "Buy 3 carrots. You need 6 and have 3.",
  };
  const adapter = fakeText();
  adapter.setResponses([{ text: answers[example.question] ?? "Test answer" }]);
  return testExample(adapter, instructions, example, []);
}

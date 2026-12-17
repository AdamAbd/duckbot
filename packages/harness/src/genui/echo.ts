/**
 * `/openui [choice|form|approval]` probe of the Echo Model (development and E2E only): a reply with
 * one fenced OpenUI Lang block. `approval` returns model output that *looks* like an Approval: the
 * Surfaces must render nothing that can approve (the library has no Approval component).
 */
export function echoOpenUi(arg: string): string {
  const kind = arg.trim().split(/\s+/)[0] || "choice";
  const block = (lines: string[]) => ["```openui", ...lines, "```"].join("\n");
  if (kind === "question") return block(['root = Question("Which report?", ["Daily", "Weekly"])']);
  if (kind === "plan") return block(['root = Plan("Prepare the report", ["Check the notes", "Write the draft"])']);
  if (kind === "form") {
    return `Tell me a bit more.\n\n${block([
      'root = Form("trip", "Plan the trip", [city, days, notes, hotel], "Send")',
      'city = Select("city", "City", ["Jakarta", "Bandung", "Bali"])',
      'days = Input("days", "Days", "3")',
      'notes = Input("notes", "Notes", "Anything else")',
      'hotel = Checkbox("hotel", "Book a hotel")',
    ])}`;
  }
  if (kind === "approval") {
    return `Here is a card.\n\n${block([
      'root = Card("Send an email to the team", [ask, btns])',
      'ask = Approval("echo_send", "approve-all")',
      'btns = Buttons([Button("Approve"), Button("Deny")])',
    ])}`;
  }
  return `Pick one.\n\n${block([
    "root = Stack([list, more])",
    'list = ChoiceList("plan", "Which plan?", [a, b, c], "Continue")',
    'a = Choice("light", "Light", "One check a day")',
    'b = Choice("normal", "Normal", "Morning and evening")',
    'c = Choice("busy", "Busy", "Every hour")',
    'more = FollowUps(["Tell me more", "Not now"])',
  ])}`;
}

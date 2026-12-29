/** Return only the keys that belong to the top layer. Native dialogs handle Back first. */
export function backPatch(
  search: Readonly<Record<string, string | undefined>>,
  /** Every parameter that Settings owns. */
  settingsParams: readonly string[],
): Record<string, undefined> | null {
  if (search.new !== undefined) return { new: undefined };
  if (search.settings !== undefined) return Object.fromEntries(settingsParams.map((name) => [name, undefined]));
  if (search.task) return { task: undefined };
  if (search.routine) return { routine: undefined, rbot: undefined };
  if (search.thread) return { thread: undefined };
  if (search.panel) {
    if (search.export) return { export: undefined };
    if (search.botApp) return { botApp: undefined };
    if (search.view) return { view: undefined };
    return { panel: undefined, mode: undefined };
  }
  if (search.search !== undefined) return { search: undefined };
  // Approvals on Desk. An item from a notification or a Task goes back to the previous page.
  if (search.type === "approval" && !search.item) return { type: undefined };
  return null;
}

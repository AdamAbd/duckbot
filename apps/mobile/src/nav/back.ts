/** Return only the keys that belong to the top layer. Native dialogs handle Back first. */
export function backPatch(search: Readonly<Record<string, string | undefined>>) {
  if (search.new !== undefined) return { new: undefined };
  if (search.settings !== undefined) {
    return {
      settings: undefined,
      provider: undefined,
      add: undefined,
      review: undefined,
      mcp: undefined,
      pair: undefined,
      q: undefined,
    };
  }
  if (search.task) return { task: undefined };
  if (search.routine) return { routine: undefined, rbot: undefined };
  if (search.thread) return { thread: undefined };
  if (search.panel) {
    if (search.export) return { export: undefined };
    if (search.view) return { view: undefined };
    return { panel: undefined, mode: undefined };
  }
  return null;
}

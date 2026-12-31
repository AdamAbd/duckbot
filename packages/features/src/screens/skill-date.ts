/** Catalog days are UTC dates, including when the User is west of UTC. */
export const skillDate = (at: string) =>
  new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

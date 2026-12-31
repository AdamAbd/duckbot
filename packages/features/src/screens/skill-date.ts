/** A catalog day (`2026-12-25`) is the same day everywhere. A time shows the day of the User. */
export const skillDate = (at: string) =>
  new Date(at).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    ...(at.length === 10 ? { timeZone: "UTC" } : {}),
  });

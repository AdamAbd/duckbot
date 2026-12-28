import { afterEach, expect, it, vi } from "vite-plus/test";
import { cityOf, matchesCity, sameClock, timeZoneChoices, timeZoneLabel } from "./time-zones";

afterEach(() => void vi.unstubAllGlobals());

const NOW = new Date("2026-12-28T09:00:00Z");
const find = (query: string) => timeZoneChoices("Asia/Jakarta").filter((zone) => matchesCity(zone, query));

it("names a zone by its city and its offset", () => {
  expect(timeZoneLabel("Asia/Jakarta", NOW)).toBe("Jakarta (GMT+7)");
  expect(timeZoneLabel("Europe/London", NOW)).toBe("London (GMT+0)");
  expect(timeZoneLabel("America/New_York", NOW)).toBe("New York (GMT-5)");
  expect(cityOf("Asia/Calcutta")).toBe("Kolkata");
});

it("starts with the zone of the User and the popular cities, and has each zone one time", () => {
  const zones = timeZoneChoices("Asia/Tokyo");
  expect(zones.slice(0, 4)).toEqual(["Asia/Tokyo", "Asia/Jakarta", "Asia/Singapore", "Australia/Sydney"]);
  expect(zones).toContain("UTC");
  expect(zones.length).toBeGreaterThan(300);
  expect(new Set(zones).size).toBe(zones.length);
  const kolkata = timeZoneChoices("Asia/Kolkata").filter((z) => cityOf(z) === "Kolkata");
  expect(kolkata).toEqual(["Asia/Kolkata"]);
});

it.each([
  ["tokyo", "Asia/Tokyo"],
  ["new y", "America/New_York"],
  ["São P", "America/Sao_Paulo"],
  ["san francisco", "America/Los_Angeles"],
  ["Surabaya", "Asia/Jakarta"],
  ["beijing", "Asia/Shanghai"],
])("finds the city %s", (query, zone) => {
  expect(find(query)).toEqual([zone]);
});

it("finds the new and the old name of a city", () => {
  expect(find("kolkata")).toEqual(find("calcutta"));
  expect(find("kolkata")).toHaveLength(1);
  expect(find("no such place")).toEqual([]);
});

it("finds all cities when the system has no list, as in the mobile app", () => {
  vi.stubGlobal("Intl", { DateTimeFormat: Intl.DateTimeFormat });
  for (const city of ["Athens", "Dhaka", "Stockholm", "Lima", "Kathmandu", "New Delhi"])
    expect(find(city), city).toHaveLength(1);
});

it("compares the clocks of two zones for a full year", () => {
  expect(sameClock("Asia/Calcutta", "Asia/Kolkata", NOW)).toBe(true);
  expect(sameClock("Asia/Jakarta", "Asia/Tokyo", NOW)).toBe(false);
  // The same clock in winter only.
  expect(sameClock("Europe/London", "Africa/Abidjan", NOW)).toBe(false);
});

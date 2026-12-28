/** Names, search, and offsets for the Time zone picker. */

/** The first cities of the list (Figma 09.05). */
const POPULAR = [
  "Asia/Jakarta",
  "Asia/Singapore",
  "Asia/Tokyo",
  "Australia/Sydney",
  "Europe/London",
  "America/New_York",
];

/** Old IANA names that some systems still give. */
const NEW_NAMES: Record<string, string> = {
  Calcutta: "Kolkata",
  Saigon: "Ho Chi Minh City",
  Ho_Chi_Minh: "Ho Chi Minh City",
  Katmandu: "Kathmandu",
  Rangoon: "Yangon",
  Dacca: "Dhaka",
  Kiev: "Kyiv",
  Godthab: "Nuuk",
  Faeroe: "Faroe",
};

/**
 * More cities to find for each zone. The last part of the zone is a search word already. The keys are
 * also the list when the system gives none.
 */
const CITIES: Record<string, string> = {
  "Africa/Cairo": "Alexandria Giza",
  "Africa/Johannesburg": "Cape Town Durban Pretoria",
  "Africa/Lagos": "Abuja",
  "Africa/Nairobi": "Mombasa",
  "America/Argentina/Buenos_Aires": "Cordoba Rosario",
  "America/Bogota": "Medellin Cali",
  "America/Chicago": "Dallas Houston Austin New Orleans Minneapolis",
  "America/Denver": "Salt Lake City Boulder",
  "America/Los_Angeles": "San Francisco Seattle San Diego Las Vegas Portland San Jose",
  "America/Mexico_City": "Guadalajara Puebla",
  "America/New_York": "Boston Washington Miami Atlanta Philadelphia",
  "America/Phoenix": "Tucson",
  "America/Sao_Paulo": "Rio de Janeiro Brasilia",
  "America/Toronto": "Montreal Ottawa Quebec",
  "America/Vancouver": "Victoria",
  "Asia/Bangkok": "Chiang Mai Phuket",
  "Asia/Calcutta": "Mumbai Delhi Bengaluru Bangalore Chennai Hyderabad Pune",
  "Asia/Dubai": "Abu Dhabi",
  "Asia/Hong_Kong": "Kowloon",
  "Asia/Jakarta": "Surabaya Bandung Medan Yogyakarta Semarang Palembang",
  "Asia/Jayapura": "Ambon",
  "Asia/Jerusalem": "Tel Aviv Haifa",
  "Asia/Karachi": "Lahore Islamabad",
  "Asia/Kuala_Lumpur": "Penang Johor Bahru",
  "Asia/Makassar": "Bali Denpasar Manado",
  "Asia/Manila": "Cebu Davao Quezon City",
  "Asia/Riyadh": "Jeddah Mecca Medina",
  "Asia/Saigon": "Hanoi Da Nang",
  "Asia/Seoul": "Busan Incheon",
  "Asia/Shanghai": "Beijing Shenzhen Guangzhou Chengdu Hangzhou",
  "Asia/Singapore": "",
  "Asia/Taipei": "Kaohsiung",
  "Asia/Tokyo": "Osaka Kyoto Nagoya Sapporo Fukuoka Yokohama",
  "Australia/Perth": "",
  "Australia/Sydney": "Canberra Newcastle",
  "Europe/Amsterdam": "Rotterdam The Hague",
  "Europe/Berlin": "Munich Hamburg Frankfurt Cologne",
  "Europe/Istanbul": "Ankara Izmir",
  "Europe/Lisbon": "Porto",
  "Europe/London": "Manchester Edinburgh Birmingham Glasgow",
  "Europe/Madrid": "Barcelona Valencia Seville",
  "Europe/Moscow": "Saint Petersburg",
  "Europe/Paris": "Lyon Marseille",
  "Europe/Rome": "Milan Naples Venice Florence",
  "Europe/Warsaw": "Krakow",
  "Europe/Zurich": "Geneva Basel Bern",
  "Pacific/Auckland": "Wellington Christchurch",
  "Pacific/Honolulu": "Hawaii",
};

/** Two names of one zone. The picker shows one row for them. */
const SAME: Record<string, string> = {
  "Asia/Kolkata": "Asia/Calcutta",
  "Asia/Ho_Chi_Minh": "Asia/Saigon",
  "America/Buenos_Aires": "America/Argentina/Buenos_Aires",
};

const lastPart = (zone: string) => zone.split("/").pop() ?? zone;

/** `Asia/Calcutta` → `Kolkata`. */
export function cityOf(zone: string): string {
  const name = lastPart(zone);
  return NEW_NAMES[name] ?? name.replace(/_/g, " ");
}

/** `GMT+7`, `GMT+0`, or empty when the system does not know. */
export function zoneOffset(zone: string, now = new Date()): string {
  try {
    const offset =
      new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "shortOffset" })
        .formatToParts(now)
        .find((p) => p.type === "timeZoneName")?.value ?? "";
    return offset === "GMT" || offset === "UTC" ? "GMT+0" : offset;
  } catch {
    return "";
  }
}

/** `Jakarta (GMT+7)`. */
export function timeZoneLabel(zone: string, now = new Date()): string {
  const offset = zoneOffset(zone, now);
  return offset ? `${cityOf(zone)} (${offset})` : cityOf(zone);
}

const plain = (text: string) =>
  text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[_\s]+/g, " ")
    .trim();

export function matchesCity(zone: string, query: string): boolean {
  const words = `${cityOf(zone)} ${lastPart(zone)} ${CITIES[SAME[zone] ?? zone] ?? ""}`;
  return ` ${plain(words)}`.includes(` ${plain(query)}`) || plain(cityOf(zone)).includes(plain(query));
}

/** The zone of the User, then the popular cities, then all the others by name. */
export function timeZoneChoices(selected: string): string[] {
  const intl = Intl as unknown as { supportedValuesOf?: (key: string) => string[] };
  // The JavaScript engine of the mobile app can have no list.
  const all = intl.supportedValuesOf?.("timeZone") ?? Object.keys(CITIES);
  const byName = [...all, "UTC"].sort((a, b) => cityOf(a).localeCompare(cityOf(b)));
  const seen = new Set<string>();
  return [selected, ...POPULAR, ...byName].filter((zone) => {
    const key = SAME[zone] ?? zone;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

const WEEK = 7 * 86_400_000;

/** Two zones with the same clock for the next year, for example Asia/Calcutta and Asia/Kolkata. */
export function sameClock(a: string, b: string, now = new Date()): boolean {
  if (a === b) return true;
  try {
    const [x, y] = [a, b].map(
      (timeZone) => new Intl.DateTimeFormat("en-US", { timeZone, dateStyle: "short", timeStyle: "short" }),
    );
    return Array.from({ length: 53 }, (_, i) => new Date(now.getTime() + i * WEEK)).every(
      (d) => x!.format(d) === y!.format(d),
    );
  } catch {
    return false;
  }
}

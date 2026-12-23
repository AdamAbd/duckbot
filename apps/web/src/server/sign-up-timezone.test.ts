import { expect, it } from "vite-plus/test";
import { signUpTimezone } from "./sign-up-timezone";

it("saves the device timezone of a new User, from the OAuth state first (EG-10)", () => {
  expect(signUpTimezone(undefined, "Asia/Jakarta")).toBe("Asia/Jakarta");
  // Better Auth puts the default `UTC` on an OAuth User; the state holds the device value.
  expect(signUpTimezone("Europe/Paris", "UTC")).toBe("Europe/Paris");
  expect(signUpTimezone("Not/AZone", { x: 1 })).toBe("UTC");
});

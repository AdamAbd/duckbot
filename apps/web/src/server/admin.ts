import { getSession } from "./auth";
import { env } from "./env";

export function isOwner(userId: string | undefined) {
  return !!env.ADMIN_OWNER_ID?.trim() && userId === env.ADMIN_OWNER_ID;
}

export async function canOpenAdmin(request: Request) {
  try {
    return isOwner((await getSession(request.headers, false))?.userId);
  } catch {
    // A stopped account or a failed session check has no access.
    return false;
  }
}

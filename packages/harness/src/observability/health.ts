type Service = "Chat" | "Routines" | "Email" | "Notifications";

/** A slow write must never replace a newer measurement or interrupt service. */
export async function measureService(db: D1Database, service: Service, started: number, at = Date.now()) {
  const duration = at - started;
  if (!Number.isSafeInteger(duration) || duration < 0) return;
  try {
    await db
      .prepare(`INSERT INTO admin_health(service,measured_at,duration) VALUES(?,?,?)
 ON CONFLICT(service) DO UPDATE SET measured_at=excluded.measured_at, duration=excluded.duration
 WHERE excluded.measured_at > admin_health.measured_at`)
      .bind(service, at, duration)
      .run();
  } catch {
    // Let the old measurement expire when D1 is unavailable.
  }
}

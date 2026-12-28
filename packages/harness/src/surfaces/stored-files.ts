/** Delete each R2 object under `prefix`. End it with a slash, so that `grp_1` stays apart from `grp_10`. */
export async function deleteStoredFiles(R2: Pick<R2Bucket, "list" | "delete">, prefix: string): Promise<void> {
  for (;;) {
    // No cursor: each pass deletes what it listed, so the first page is always the rest.
    const { objects } = await R2.list({ prefix });
    if (objects.length === 0) return;
    await R2.delete(objects.map((o) => o.key));
  }
}

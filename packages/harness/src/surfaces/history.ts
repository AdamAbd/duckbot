/** Read one more row at each boundary. Sequence numbers stay fixed when new messages arrive. */
export function historyPage<T>(
  page: string,
  lookup: (id: string) => { seq: number } | undefined,
  read: (forward: boolean, bound: number | undefined, count: number) => T[],
) {
  if (page.startsWith("around:")) {
    const target = lookup(page.slice(7));
    if (!target) return { rows: [], older: false, newer: false };
    const left = read(false, target.seq, 25);
    const right = read(true, target.seq - 1, 25);
    return {
      rows: [...left.slice(0, 25).reverse(), ...right.slice(0, 25)],
      older: left.length > 25,
      newer: right.length > 25,
    };
  }
  const forward = page.startsWith("after:");
  const result = read(forward, page === "latest" ? undefined : Number(page.split(":")[1]), 50);
  const rows = result.slice(0, 50);
  return {
    rows: forward ? rows : rows.reverse(),
    older: forward || result.length > 50,
    newer: forward ? result.length > 50 : page !== "latest",
  };
}

export function pageEdges<T extends object>(rows: T[], page?: { older: boolean; newer: boolean }): T[] {
  if (!page) return rows;
  return rows.map((row, i) => ({
    ...row,
    ...(i === 0 ? { hasOlder: page.older } : {}),
    ...(i === rows.length - 1 ? { hasNewer: page.newer } : {}),
  }));
}

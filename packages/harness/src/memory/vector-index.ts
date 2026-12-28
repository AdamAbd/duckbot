import { memoryVectors } from "@duckbot/db/bot-agent";
import { eq, inArray } from "drizzle-orm";
import type { DrizzleSqliteDODatabase } from "drizzle-orm/durable-sqlite";

/**
 * Vector recall for Long-term Memory (harness.md §3). `MemoryIndex` hides the backend:
 * - `VectorizeMemoryIndex`: Cloudflare Vectorize in production (binding `VECTORIZE`, one
 *   namespace per Bot). Vectorize has no local simulator.
 * - `SqliteMemoryIndex`: a deterministic local index in the Bot's own SQLite (development,
 *   tests, and the fallback when the binding is absent).
 *
 * Embeddings use `hashEmbed`: deterministic feature hashing (no Model call, no BYOK cost, no
 * text leaves the Bot). M3+ can swap in a BYOK embedding Model behind `Embedder`.
 */

export const EMBEDDING_DIMENSIONS = 384;

export type Embedder = (text: string) => Promise<number[]>;

export function fnv1a(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

const STOP = new Set([
  "the",
  "a",
  "an",
  "and",
  "or",
  "of",
  "to",
  "in",
  "on",
  "is",
  "are",
  "for",
  "my",
  "me",
  "i",
  "it",
]);

/** Signed feature hashing over word unigrams and bigrams, L2-normalized. */
export function hashEmbed(text: string, dims = EMBEDDING_DIMENSIONS): number[] {
  const v = Array.from({ length: dims }, () => 0);
  const words = text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((w) => w.length > 1 && !STOP.has(w));
  const features = [...words, ...words.slice(1).map((w, i) => `${words[i]} ${w}`)];
  for (const f of features) {
    const h = fnv1a(f);
    v[h % dims]! += (h & 0x80000000) === 0 ? 1 : -1;
  }
  const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
  return v.map((x) => x / norm);
}

export const hashEmbedder: Embedder = async (text) => hashEmbed(text);

export function cosine(a: ReadonlyArray<number>, b: ReadonlyArray<number>): number {
  let s = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i += 1) s += a[i]! * b[i]!;
  return s;
}

export interface MemoryMatch {
  id: string;
  score: number;
}

export interface MemoryIndex {
  upsert(id: string, text: string): Promise<void>;
  remove(ids: string[]): Promise<void>;
  query(text: string, topK: number): Promise<MemoryMatch[]>;
}

type Db = DrizzleSqliteDODatabase<Record<string, unknown>>;

/** Brute-force cosine over vectors stored in the Bot's SQLite. Fine for thousands of entries. */
export class SqliteMemoryIndex implements MemoryIndex {
  constructor(
    private readonly db: Db,
    private readonly embed: Embedder = hashEmbedder,
    private readonly now: () => number = () => Date.now(),
  ) {}

  async upsert(id: string, text: string): Promise<void> {
    const vector = await this.embed(text);
    this.db
      .insert(memoryVectors)
      .values({ id, vector, updatedAt: this.now() })
      .onConflictDoUpdate({ target: memoryVectors.id, set: { vector, updatedAt: this.now() } })
      .run();
  }

  async remove(ids: string[]): Promise<void> {
    if (ids.length > 0) this.db.delete(memoryVectors).where(inArray(memoryVectors.id, ids)).run();
  }

  async query(text: string, topK: number): Promise<MemoryMatch[]> {
    const q = await this.embed(text);
    return this.db
      .select()
      .from(memoryVectors)
      .all()
      .map((r) => ({ id: r.id, score: cosine(q, r.vector as number[]) }))
      .filter((m) => m.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, topK);
  }

  has(id: string): boolean {
    return (
      this.db.select({ id: memoryVectors.id }).from(memoryVectors).where(eq(memoryVectors.id, id)).get() !== undefined
    );
  }
}

/** Cloudflare Vectorize, one namespace per Bot. Ids are Long-term Memory ids. No text is stored. */
export class VectorizeMemoryIndex implements MemoryIndex {
  constructor(
    private readonly index: VectorizeIndex,
    private readonly namespace: string,
    private readonly embed: Embedder = hashEmbedder,
  ) {}

  async upsert(id: string, text: string): Promise<void> {
    await this.index.upsert([{ id, values: await this.embed(text), namespace: this.namespace }]);
  }

  async remove(ids: string[]): Promise<void> {
    if (ids.length > 0) await this.index.deleteByIds(ids);
  }

  async query(text: string, topK: number): Promise<MemoryMatch[]> {
    const res = await this.index.query(await this.embed(text), { topK, namespace: this.namespace });
    return res.matches.map((m) => ({ id: m.id, score: m.score }));
  }
}

/** Vectorize namespace (max 64 bytes) for one Bot: a hash of `userId:botId`. */
export async function vectorNamespace(botAgentName: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(botAgentName));
  return `bot-${[...new Uint8Array(digest)]
    .slice(0, 16)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")}`;
}

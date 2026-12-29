import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** Test-only: opens a ZIP file with Python, so a different program reads it. It checks each checksum. */
export function unzip(bytes: Uint8Array): Record<string, string> {
  const folder = mkdtempSync(join(tmpdir(), "zip-"));
  try {
    const file = join(folder, "data.zip");
    writeFileSync(file, bytes);
    const script =
      "import base64,json,sys,zipfile\nz=zipfile.ZipFile(sys.argv[1])\nassert z.testzip() is None\nprint(json.dumps([[n,base64.b64encode(z.read(n)).decode()] for n in z.namelist()]))";
    const out = execFileSync("python3", ["-I", "-c", script, file], { encoding: "utf8", maxBuffer: 1024 ** 3 });
    const list = JSON.parse(out) as Array<[string, string]>;
    if (new Set(list.map(([name]) => name)).size !== list.length) throw new Error("Two entries have the same name");
    return Object.fromEntries(list.map(([name, content]) => [name, Buffer.from(content, "base64").toString("utf8")]));
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

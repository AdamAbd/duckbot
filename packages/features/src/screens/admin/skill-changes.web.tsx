import type { SkillComparison } from "@duckbot/domain";
import { FileText } from "lucide-react";
import { Card } from "@duckbot/ui";

export function SkillChanges({ comparison, fileCount }: { comparison: SkillComparison; fileCount: number }) {
  const total = fileCount + comparison.files.filter((file) => file.kind === "removed").length;
  return (
    <Card className="min-w-0 p-4">
      <header>
        <h2 className="font-medium">What changed</h2>
        <p className="text-muted-foreground">
          {comparison.files.length} of {total} {total === 1 ? "file" : "files"}
        </p>
      </header>
      {!comparison.files.length ? <p>No file changed.</p> : null}
      {comparison.files.map(({ path, chunks, kind }) => {
        const lines = chunks?.reduce((total, chunk) => total + chunk.text.replace(/\n$/, "").split("\n").length, 0);
        return (
          <section key={path} className="min-w-0 overflow-hidden rounded-xl border">
            <h3 className="flex items-center gap-2 px-3 py-2.5 font-medium">
              <FileText aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1 wrap-anywhere">
                {path}
                {kind !== "changed" ? " · " + kind : null}
              </span>
              {lines !== undefined ? (
                <span className="font-normal text-muted-foreground">
                  {lines} {lines === 1 ? "line" : "lines"}
                </span>
              ) : null}
            </h3>
            {chunks ? (
              <div className="max-h-96 overflow-y-auto">
                {chunks.map(({ added, text }, i) => (
                  <pre
                    key={i}
                    className={
                      "px-3 py-1 font-sans text-sm whitespace-pre-wrap wrap-anywhere " +
                      (added ? "bg-emerald-500/10" : "bg-destructive/10")
                    }
                  >
                    {text.replace(/^/gm, added ? "+ " : "− ").replace(/\n[+−] $/, "")}
                  </pre>
                ))}
              </div>
            ) : (
              <p className="px-3 pb-2 text-muted-foreground">Binary file</p>
            )}
          </section>
        );
      })}
    </Card>
  );
}

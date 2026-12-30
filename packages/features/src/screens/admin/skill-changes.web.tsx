import type { SkillComparison } from "@duckbot/domain";
import { Card } from "@duckbot/ui";

export function SkillChanges({ comparison }: { comparison: SkillComparison }) {
  return (
    <Card className="min-w-0 p-4">
      <header>
        <h2 className="font-medium">What changed</h2>
        <p className="text-muted-foreground">Users keep their version until they select Update.</p>
      </header>
      {!comparison.files.length ? <p>No file changed.</p> : null}
      {comparison.files.map(({ path, chunks, kind }) => (
        <section key={path} className="min-w-0 overflow-hidden rounded-xl border">
          <h3 className="px-3 py-2 font-medium wrap-anywhere">
            {path} · {kind}
          </h3>
          {chunks ? (
            <div className="max-h-96 overflow-y-auto">
              {chunks.map(({ added, text }, i) => (
                <pre
                  key={i}
                  className={
                    "px-3 py-1 text-xs whitespace-pre-wrap wrap-anywhere " +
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
      ))}
    </Card>
  );
}

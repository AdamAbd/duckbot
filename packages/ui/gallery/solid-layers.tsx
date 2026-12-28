const SHADOWS = [
  ["card", "bg-raised shadow-solid-card"],
  ["raised", "bg-raised shadow-solid-raised"],
  ["primary", "border border-primary-border bg-linear-to-b from-primary-top to-primary shadow-solid-primary"],
  ["inset", "bg-track shadow-solid-inset"],
  ["switch-on", "bg-primary shadow-solid-switch-on"],
  ["switch-off", "bg-track shadow-solid-switch-off"],
  ["thumb", "bg-switch-thumb shadow-solid-thumb"],
  ["round", "bg-raised shadow-solid-round"],
  ["composer", "bg-raised shadow-solid-composer"],
  ["menu", "bg-popover shadow-solid-menu"],
  ["dialog", "bg-popover shadow-solid-dialog"],
  ["drawer", "bg-popover shadow-solid-drawer"],
] as const;
const COLORS = [
  ["raised", "bg-raised"],
  ["raised-active", "bg-raised-active"],
  ["track", "bg-track"],
  ["divider", "bg-divider"],
  ["subtle", "bg-subtle"],
  ["warning", "bg-warning"],
  ["count", "bg-count"],
  ["count-foreground", "bg-count-foreground"],
  ["switch-thumb", "bg-switch-thumb"],
  ["primary-top", "bg-primary-top"],
  ["primary-border", "bg-primary-border"],
  ["tint/chief-of-staff", "bg-tint-chief-of-staff"],
  ["tint/research-bot", "bg-tint-research-bot"],
  ["tint/code-bot", "bg-tint-code-bot"],
  ["tint/blue", "bg-tint-blue"],
  ["tint/violet", "bg-tint-violet"],
  ["tint/pink", "bg-tint-pink"],
  ["tint/cyan", "bg-tint-cyan"],
  ["tint/yellow", "bg-tint-yellow"],
] as const;

function Swatches({ items }: { items: readonly (readonly [string, string])[] }) {
  return (
    <div className="grid grid-cols-6 gap-6 text-sm">
      {items.map(([name, swatch]) => (
        <div key={name} className="flex flex-col gap-2">
          <div className={`h-16 rounded-surface ${swatch}`} />
          {name}
        </div>
      ))}
    </div>
  );
}

/** The Solid Layers tokens in light and dark. */
export function SolidLayers() {
  return (
    <>
      {["", "dark"].map((theme) => (
        <div
          key={theme}
          className={`${theme} flex w-[1056px] flex-col gap-6 rounded-surface bg-sidebar p-8 text-foreground`}
        >
          <Swatches items={COLORS} />
          <Swatches items={SHADOWS} />
        </div>
      ))}
    </>
  );
}

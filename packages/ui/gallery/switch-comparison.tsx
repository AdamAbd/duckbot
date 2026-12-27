import { Switch as Base } from "@base-ui/react/switch";
import { Switch, SwitchThumb } from "@ui-sdk/react/switch";
import { Switch as Radix } from "radix-ui";
import { useState } from "react";

const track =
  "relative inline-flex h-6 w-11 items-center rounded-full bg-muted-foreground p-0.5 focus-visible:ring-2 focus-visible:ring-ring data-checked:bg-brand-duck-blue data-[state=checked]:bg-brand-duck-blue";
const thumb =
  "block size-5 rounded-full bg-white shadow-sm motion-safe:transition-transform data-checked:translate-x-5 data-[state=checked]:translate-x-5";

export function SwitchComparison({ disabled = false }: { disabled?: boolean }) {
  const [checked, setChecked] = useState(false);
  const props = { checked, onCheckedChange: setChecked, disabled, className: track };
  return (
    <div className="grid max-w-3xl gap-4 sm:grid-cols-3">
      {(
        [
          [
            "Radix UI",
            <Radix.Root key="radix" {...props}>
              <Radix.Thumb className={thumb} />
            </Radix.Root>,
          ],
          [
            "Base UI",
            <Base.Root key="base" {...props}>
              <Base.Thumb className={thumb} />
            </Base.Root>,
          ],
          [
            "UI SDK",
            <Switch key="sdk" {...props}>
              <SwitchThumb className={thumb} />
            </Switch>,
          ],
        ] as const
      ).map(([name, control]) => (
        <div key={name} className="rounded-surface border border-border bg-card p-4 shadow-sm">
          <p className="mb-4 font-semibold">{name}</p>
          <label className="flex items-center justify-between gap-2 text-sm">
            <span>
              <span className="sr-only">{name}</span> Notifications
            </span>
            {control}
          </label>
        </div>
      ))}
    </div>
  );
}

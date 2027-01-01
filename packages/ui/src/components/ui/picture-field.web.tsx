import { useRef } from "react";
import { Avatar, AvatarFallback, AvatarImage } from "./avatar";
import { Button } from "./button";
import type { PictureFieldProps } from "./picture-field.types";

export function PictureField({ picture, initials, disabled = false, onFile, onRemove }: PictureFieldProps) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div data-slot="picture-field" className="flex items-center gap-4">
      <Avatar className="size-15">
        {picture ? <AvatarImage src={picture} alt="Your picture" /> : null}
        <AvatarFallback className="bg-track font-semibold text-foreground">{initials}</AvatarFallback>
      </Avatar>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" size="sm" disabled={disabled} onClick={() => input.current?.click()}>
          Upload picture
        </Button>
        {onRemove ? (
          <Button variant="ghost" size="sm" disabled={disabled} onClick={onRemove}>
            Remove
          </Button>
        ) : null}
      </div>
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        aria-label="Picture file"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          // The same file again is also a choice.
          e.target.value = "";
          if (file) onFile?.(file);
        }}
      />
    </div>
  );
}

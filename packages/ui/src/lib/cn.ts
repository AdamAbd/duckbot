import { createCn } from "cn/config";

/**
 * `cn` for every component of this package. The default one reads `shadow-solid-*` as a shadow
 * color, so an old `shadow-*` class stayed beside it. Import `cn` from here, not from the package.
 */
export const cn = createCn({
  extend: { theme: { shadow: [(value: string) => value.startsWith("solid-")] } },
});

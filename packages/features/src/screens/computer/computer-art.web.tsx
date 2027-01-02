// Figma 06, F1 and F8. Keep these assets in the same bundle as Settings.
const logo = new URL("./instabox.svg", import.meta.url).href;

export function InstaboxMark({ large }: { large: boolean }) {
  return <img src={logo} alt="" className={large ? "size-7 dark:invert" : "size-5 dark:invert"} />;
}

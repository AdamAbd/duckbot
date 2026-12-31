// Figma 06, F1 and F8. Keep these assets in the same bundle as Settings.
const desktop = new URL("./desktop-illustration.png", import.meta.url).href;
const logo = new URL("./instabox.svg", import.meta.url).href;

export function DesktopIllustration() {
  return <img src={desktop} alt="" className="hidden w-[36%] self-stretch object-cover md:block" />;
}

export function InstaboxMark({ large }: { large: boolean }) {
  return <img src={logo} alt="" className={large ? "size-7 dark:invert" : "size-5 dark:invert"} />;
}

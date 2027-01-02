const desktop = new URL("./desktop-illustration.png", import.meta.url).href;

export function DesktopIllustration() {
  return <img src={desktop} alt="" className="h-[140px] w-full self-stretch object-cover md:h-auto md:w-[36%]" />;
}

export async function shareAppLink(url: string) {
  await navigator.share({ url });
}

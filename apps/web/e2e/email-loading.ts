import type { Browser } from "./f1-browser";

/** Hold only the first Email read so the pictures include the actual loading and retry controls. */
export function emailLoading(browser: Browser, open: () => void, capture: (name: string) => void) {
  browser.js(`(()=>{
    const original=window.fetch;
    let release;
    const wait=new Promise(resolve=>{release=resolve});
    window.resumeEmail=()=>{window.fetch=original;release()};
    window.failEmail=release;
    window.fetch=async(input,init)=>{
      if(new URL(input.url??input,location.href).pathname==="/api/email"){
        await wait;
        return Response.json({error:{code:"bad_request",message:"Try again."}},{status:400});
      }
      return original(input,init);
    };
    return true;
  })()`);
  try {
    open();
    browser.waitFor('!!document.querySelector(\'[role="progressbar"][aria-label="Loading"]\')');
    capture("loading");
    browser.js("(window.failEmail(),true)");
    browser.waitText("Could not load your email settings");
    capture("error");
  } finally {
    browser.js("(window.resumeEmail(),true)");
  }
  browser.clickButton("Try again");
}

import { matchRoute, StatusPage } from "@duckbot/features";
import { renderToStaticMarkup } from "react-dom/server";
import appCss from "#/styles.css?url";

/** Keep the response usable even when the router cannot start. */
function errorDocument(status: 404 | 500, head: boolean) {
  const html = head
    ? null
    : "<!doctype html>" +
      renderToStaticMarkup(
        <html lang="en">
          <head>
            <meta charSet="utf-8" />
            <meta name="viewport" content="width=device-width, initial-scale=1" />
            <meta name="robots" content="noindex" />
            <title>
              {status === 404 ? "404 · Page not found · Duck Bot" : "500 · Something went wrong · Duck Bot"}
            </title>
            <link rel="icon" href="/favicon.svg" />
            <link rel="stylesheet" href={appCss} />
          </head>
          <body>
            <StatusPage status={status} />
          </body>
        </html>,
      );
  return new Response(html, {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  });
}

export async function servePage(request: Request, handle: () => Response | Promise<Response>) {
  const path = new URL(request.url).pathname;
  const head = request.method === "HEAD";
  if ((!head && request.method !== "GET") || path.startsWith("/api/") || path.startsWith("/_server/")) return handle();
  if (path === "/500") return errorDocument(500, head);
  let response: Response;
  try {
    response = await handle();
  } catch {
    return errorDocument(500, head);
  }
  if (response.status === 500) return errorDocument(500, head);
  if (
    response.status === 404 ||
    (response.status === 200 &&
      response.headers.get("content-type")?.includes("text/html") &&
      path !== "/desktop/signed-in" &&
      !matchRoute(path))
  ) {
    return errorDocument(404, head);
  }
  return response;
}

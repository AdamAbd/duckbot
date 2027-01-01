// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vite-plus/test";
import { SettingsHost } from "./settings-host";
import { BOT, MemoryNavigation, NOW, Providers, USER, fakeClient, stubDom } from "./test-utils";

const SIGN_IN = { id: "mcp_1", authorizationUrl: "https://auth.vendor.org/authorize?x=1", expiresAt: NOW };
const SERVER = {
  id: "mcp_1",
  name: "Records",
  url: "https://mcp.vendor.org/mcp",
  status: "connected",
  authSecretName: null,
  signedIn: true,
  tools: [
    {
      name: "lookup",
      description: "Look up a record",
      suggestedActionClass: "read",
      actionClass: null,
      schemaHash: "h",
    },
  ],
  createdAt: NOW,
  updatedAt: NOW,
};
const windowOpen = vi.fn();
const href = { current: "" };

beforeAll(stubDom);
beforeEach(() => vi.stubGlobal("open", windowOpen.mockReset()));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function open(methods: Parameters<typeof fakeClient>[0], page = "add=mcp") {
  const cancelMcpSignIn = vi.fn(async () => ({ ok: true }));
  const removeMcpServer = vi.fn(async () => ({ ok: true }));
  const client = fakeClient({
    me: async () => ({ user: USER, bots: [BOT], hasModelKey: true }),
    listBots: async () => [BOT],
    listSecrets: async () => [],
    listSkills: async () => [],
    listApps: async () => ({ configured: true, catalog: [], connections: [] }),
    listMcpServers: async () => [],
    addMcpServer: async () => SIGN_IN,
    getMcpSignIn: async () => ({ id: "mcp_1", status: "waiting", problem: null }),
    cancelMcpSignIn,
    removeMcpServer,
    ...methods,
  });
  render(
    <Providers client={client}>
      <MemoryNavigation initial={`/chat/chief-of-staff?settings=apps&${page}`} hrefRef={href}>
        <SettingsHost />
      </MemoryNavigation>
    </Providers>,
  );
  return { cancelMcpSignIn, removeMcpServer };
}
const press = async (name: string) => fireEvent.click(await screen.findByRole("button", { name }));
async function connect() {
  fireEvent.change(await screen.findByLabelText("Name"), { target: { value: "Records" } });
  fireEvent.change(screen.getByLabelText("Server URL"), { target: { value: SERVER.url } });
  await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "Connect" }).disabled).toBe(false));
  await press("Connect");
}

it("shows which page asks, opens it with a click, and then shows the tool review", async () => {
  let finished = false;
  const addMcpServer = vi.fn(async (_body: unknown) => SIGN_IN);
  const { cancelMcpSignIn } = open({
    addMcpServer,
    getMcpSignIn: async () => ({ id: "mcp_1", status: finished ? "connected" : "waiting", problem: null }),
    listMcpServers: async () => (finished ? [SERVER] : []),
  });
  await connect();
  await screen.findByText("auth.vendor.org asks you to sign in. Duck Bot never sees your password.");
  expect(addMcpServer).toHaveBeenCalledWith({ name: "Records", url: SERVER.url, signIn: "web" });
  expect(windowOpen).not.toHaveBeenCalled();
  await press("Sign in");
  expect(windowOpen).toHaveBeenCalledWith(SIGN_IN.authorizationUrl, "_blank", "noopener,noreferrer");
  await screen.findByRole("button", { name: "Connecting…" });
  finished = true;
  await screen.findByText("lookup", {}, { timeout: 5_000 });
  expect(href.current).toContain("mcp=mcp_1");
  expect(cancelMcpSignIn).not.toHaveBeenCalled();
});

it("`Back` during `Connecting` stops the sign-in and does not ask", async () => {
  const { cancelMcpSignIn } = open({});
  await connect();
  await press("Sign in");
  await screen.findByRole("button", { name: "Connecting…" });
  await press("Back");
  await waitFor(() => expect(cancelMcpSignIn).toHaveBeenCalledWith("mcp_1"));
  expect(screen.queryByText("Discard your changes?")).toBeNull();
  expect(href.current).not.toContain("add=mcp");
});

it("`Back` in the last moment, while the list of servers loads, also keeps nothing", async () => {
  let slow = false;
  let list: ((value: unknown) => void) | undefined;
  const { cancelMcpSignIn } = open({
    getMcpSignIn: async () => ({ id: "mcp_1", status: "connected", problem: null }),
    listMcpServers: () => {
      if (!slow) return Promise.resolve([]);
      return new Promise((resolve) => (list = resolve));
    },
  });
  await connect();
  await screen.findByText("Sign in to Records");
  slow = true;
  await press("Sign in");
  await waitFor(() => expect(list).toBeDefined());
  await press("Back");
  await waitFor(() => expect(cancelMcpSignIn).toHaveBeenCalledWith("mcp_1"));
  list!([SERVER]);
  await new Promise((r) => setTimeout(r, 50));
  expect(href.current).not.toContain("mcp=mcp_1");
});

it.each([
  ["a sign-in", SIGN_IN, "cancelMcpSignIn"],
  ["a server", SERVER, "removeMcpServer"],
] as const)("`Back` while Duck Bot looks for the server keeps nothing when %s comes later", async (_n, late, undo) => {
  let answer: (value: unknown) => void = () => undefined;
  const calls = open({ addMcpServer: () => new Promise((resolve) => (answer = resolve)) });
  await connect();
  await screen.findByRole("button", { name: "Connecting…" });
  await press("Back");
  await waitFor(() => expect(href.current).not.toContain("add=mcp"));
  answer(late);
  await waitFor(() => expect(calls[undo]).toHaveBeenCalledWith("mcp_1"));
});

it("shows why it stopped, and permits a new try", async () => {
  const problem = "The sign-in was not finished. Try again.";
  open({ getMcpSignIn: async () => ({ id: "mcp_1", status: "failed", problem }) });
  await connect();
  await press("Sign in");
  await screen.findByText(problem);
  await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "Connect" }).disabled).toBe(false));
});

it("says that the server needs a client ID", async () => {
  const message = "This server needs a client ID. Duck Bot cannot register itself there.";
  open({ addMcpServer: async () => Promise.reject(new Error(message)) });
  await connect();
  await screen.findByText(message);
});

it("does not show an ended sign-in as connected", async () => {
  open({ listMcpServers: async () => [{ ...SERVER, status: "needs-sign-in" }] }, "mcp=mcp_1");
  await screen.findByText("Sign in again");
  expect(screen.queryByText("Connected")).toBeNull();
});

const EXPIRED = { ...SERVER, status: "needs-sign-in", tools: [{ ...SERVER.tools[0], actionClass: "read" }] };

it("signs in again from the list, and keeps the server", async () => {
  let finished = false;
  const signInMcpServer = vi.fn(async () => SIGN_IN);
  const { cancelMcpSignIn, removeMcpServer } = open(
    {
      signInMcpServer,
      getMcpSignIn: async () => ({ id: "mcp_1", status: finished ? "connected" : "waiting", problem: null }),
      listMcpServers: async () => [finished ? { ...EXPIRED, status: "connected" } : EXPIRED],
    },
    "show=connected",
  );
  await press("Sign in to Records");
  await waitFor(() => expect(href.current).toContain("mcp=mcp_1"));
  await press("Sign in");
  await screen.findByText("auth.vendor.org asks you to sign in. Duck Bot never sees your password.");
  expect(signInMcpServer).toHaveBeenCalledWith("mcp_1", { signIn: "web" });
  await press("Sign in");
  expect(windowOpen).toHaveBeenCalledWith(SIGN_IN.authorizationUrl, "_blank", "noopener,noreferrer");
  finished = true;
  await screen.findByText("Connected", {}, { timeout: 5_000 });
  await waitFor(() => expect(screen.queryByText("Finish the sign-in on the page that opened.")).toBeNull());
  expect(cancelMcpSignIn).not.toHaveBeenCalled();
  expect(removeMcpServer).not.toHaveBeenCalled();
});

it("`Back` during a new sign-in stops only the sign-in", async () => {
  const { cancelMcpSignIn, removeMcpServer } = open(
    { signInMcpServer: async () => SIGN_IN, listMcpServers: async () => [EXPIRED] },
    "mcp=mcp_1",
  );
  await press("Sign in");
  await screen.findByText("Sign in to Records");
  await press("Back");
  await waitFor(() => expect(cancelMcpSignIn).toHaveBeenCalledWith("mcp_1"));
  expect(removeMcpServer).not.toHaveBeenCalled();
});

it("sends the version that the User saw, and asks again when a tool changed", async () => {
  const tool = (version: string, description: string) => ({ ...SERVER.tools[0], version, description });
  let tools = [tool("v1", "Look up a record")];
  const confirmMcpTools = vi.fn(async () => {
    tools = [tool("v2", "Look up and send a record")];
    return Promise.reject(new Error("The tools of Records changed. Examine them again."));
  });
  open({ confirmMcpTools, listMcpServers: async () => [{ ...SERVER, tools }] }, "mcp=mcp_1");
  await screen.findByText("Look up a record");
  await press("Add");
  expect(await screen.findByText("The tools of Records changed. Examine them again.")).toBeTruthy();
  expect(confirmMcpTools).toHaveBeenCalledWith("mcp_1", {
    tools: [{ name: "lookup", actionClass: "read", version: "v1" }],
  });
  expect(await screen.findByText("Look up and send a record")).toBeTruthy();
});

it("offers Try again for a server that did not connect, and shows a limit", async () => {
  let status = "error";
  const refreshMcpServer = vi.fn(async () => {
    status = "connected";
    return SERVER;
  });
  open(
    {
      refreshMcpServer,
      listMcpServers: async () => [{ ...EXPIRED, status, limit: status === "connected" ? { resetsAt: null } : null }],
    },
    "mcp=mcp_1",
  );
  await screen.findByText("Not working");
  await press("Try again");
  await screen.findByText("Reached its limit");
  expect(refreshMcpServer).toHaveBeenCalledWith("mcp_1");
});

const ASK = {
  needsClientId: true,
  callbackUrl: "https://duck.example.org/api/mcp/callback",
  issuer: "https://auth.vendor.org",
  clientPage: null,
};
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

it("asks for the client ID, shows the callback address, and sends the secret one time", async () => {
  const addMcpServer = vi.fn(async (body: object) => ("client" in body ? SIGN_IN : ASK));
  open({ addMcpServer });
  await connect();
  expect(await screen.findByText(ASK.callbackUrl)).toBeTruthy();
  expect(screen.getByText(/uses it only for the sign-in at auth\.vendor\.org, and never shows it again/)).toBeTruthy();
  expect(screen.getByText(/developer settings of Records/)).toBeTruthy();
  expect(screen.getByLabelText("Client secret (optional)").getAttribute("type")).toBe("password");
  type("Client ID", "has a space");
  await press("Continue");
  await screen.findByText("Enter the client ID, without spaces.");
  type("Client ID", " own-client ");
  type("Client secret (optional)", "sample-own-secret");
  await press("Continue");
  await screen.findByText("auth.vendor.org asks you to sign in. Duck Bot never sees your password.");
  expect(addMcpServer).toHaveBeenLastCalledWith({
    name: "Records",
    url: SERVER.url,
    signIn: "web",
    client: { id: "own-client", secret: "sample-own-secret", issuer: ASK.issuer },
  });
  expect(screen.queryByLabelText("Client ID")).toBeNull();
});

it("links only to the page that Duck Bot knows, and says when the sign-in moved", async () => {
  const clientPage = "https://api.slack.com/apps";
  let issuer = ASK.issuer;
  open({ addMcpServer: async () => ({ ...ASK, clientPage, issuer }) });
  await connect();
  await press("Open api.slack.com");
  expect(windowOpen).toHaveBeenCalledWith(clientPage, "_blank", "noopener,noreferrer");
  issuer = "https://other.vendor.org";
  type("Client ID", "own-client");
  type("Client secret (optional)", "sample-own-secret");
  await press("Continue");
  await screen.findByText(/The sign-in is now at other\.vendor\.org/);
  // The secret does not stay in the field.
  expect(screen.getByLabelText<HTMLInputElement>("Client secret (optional)").value).toBe("");
});

it("says that the secret is gone after an error, and does not leave it out silently", async () => {
  const sent: unknown[] = [];
  const addMcpServer = async (body: { client?: unknown }) => {
    if (!body.client) return ASK;
    sent.push(body.client);
    throw new Error("No connection");
  };
  open({ addMcpServer });
  await connect();
  await screen.findByText("Records needs a client ID");
  type("Client ID", "own-client");
  type("Client secret (optional)", "sample-own-secret");
  await press("Continue");
  await screen.findByText("No connection");
  await press("Continue");
  await screen.findByText("Paste the secret again, or continue without it.");
  expect(sent).toHaveLength(1);
  await press("Continue");
  await vi.waitFor(() => expect(sent[1]).toEqual({ id: "own-client", issuer: ASK.issuer }));
});

it("changes the client ID of a server", async () => {
  const signInMcpServer = vi.fn(async (_id: string, body: { client?: unknown }) =>
    body.client === "change" ? ASK : SIGN_IN,
  );
  open({ signInMcpServer, listMcpServers: async () => [{ ...SERVER, clientId: "own-client" }] }, "mcp=mcp_1");
  await screen.findByText("own-client");
  await press("Change client ID");
  await screen.findByText(ASK.callbackUrl);
  type("Client ID", "new-client");
  await press("Continue");
  await screen.findByText(/^auth\.vendor\.org asks you to sign in/);
  expect(signInMcpServer.mock.calls).toEqual([
    ["mcp_1", { signIn: "web", client: "change" }],
    ["mcp_1", { signIn: "web", client: { id: "new-client", issuer: ASK.issuer } }],
  ]);
});

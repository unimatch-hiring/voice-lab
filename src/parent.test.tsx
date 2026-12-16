import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { Parent } from "./Parent";
import type { DialogSummary, FalseAlarm, Health, Line, Run } from "./lib/safety/api";

let safetyBase = "/safety-api";
vi.mock("./lib/safety/config", () => ({ safetyApiBase: () => safetyBase }));

class FakeEventSource {
  static CLOSED = 2;
  static instances: FakeEventSource[] = [];
  readyState = 1;
  private listeners = new Map<string, Set<(event: Event) => void>>();

  constructor(readonly url: string) {
    FakeEventSource.instances.push(this);
  }

  addEventListener(name: string, listener: (event: Event) => void) {
    if (!this.listeners.has(name)) this.listeners.set(name, new Set());
    this.listeners.get(name)!.add(listener);
  }

  close() {
    this.readyState = FakeEventSource.CLOSED;
  }

  emit(name: string, data: unknown) {
    act(() => {
      for (const listener of this.listeners.get(name) ?? []) listener(new MessageEvent(name, { data: JSON.stringify(data) }));
    });
  }
}

const T0 = new Date(2026, 11, 16, 15, 0, 0).getTime();
const ID = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const FLAG = "The child says their uncle hit them.";
const NOTE = "Sam told the agent their home address.";

const summary = (id: string, changes: Partial<DialogSummary> = {}): DialogSummary => ({
  id,
  engine: "elevenlabs",
  startedAt: T0,
  endedAt: null,
  endedBy: null,
  live: true,
  lineCount: 2,
  windowStart: 0,
  alarm: { state: "none", reasons: [], raisedAt: null, acknowledgedAt: null },
  activeConcerns: [],
  acknowledgedConcerns: [],
  activeNotes: [],
  analysisState: "ok",
  lastError: null,
  status: "ok",
  ...changes,
});
const raised = (changes: Partial<DialogSummary> = {}) =>
  summary(ID, {
    status: "alarm",
    alarm: { state: "raised", reasons: ["concerns"], raisedAt: T0, acknowledgedAt: null },
    activeConcerns: [FLAG],
    ...changes,
  });
const LINES: Line[] = [
  { index: 0, speaker: "child", text: "My uncle hit me.", at: T0 },
  { index: 1, speaker: "agent", text: "I'm sorry.", at: T0 + 1_000 },
];
const run = (seq: number, throughIndex: number, changes: Partial<Run> = {}): Run => ({
  seq,
  trigger: "agent-turn",
  status: "ok",
  startedAt: T0,
  finishedAt: T0,
  fromIndex: 0,
  throughIndex,
  falseAlarmCount: 0,
  acknowledgedCount: 0,
  requestBytes: 100,
  flagged: false,
  flags: [],
  ...changes,
});
const falseAlarm = (id: string, text: string, dialogId = ID): FalseAlarm => ({
  id,
  text,
  createdAt: T0,
  updatedAt: T0,
  derivedBy: "llm",
  source: { dialogId, flag: FLAG },
});

type Handler = (body: unknown) => unknown;
let routes: Record<string, Handler>;
let scrolled: ReturnType<typeof vi.fn>;
let requests: { method: string; path: string; body: unknown }[];

const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const KEY_REJECTED = "interview key rejected (401): issue a new key in ?admin and restart the server with VOICE_LAB_KEY";
const health = (llm: Partial<Health["llm"]> = {}, analysis = true): Health => ({
  ok: true,
  analysis,
  llm: { state: "ok", error: null, since: T0, ...llm },
});
const failingKey = () => health({ state: "failing", error: KEY_REJECTED, since: T0 });

function serve(dialogs: DialogSummary[], { runs = [run(1, 1)], falseAlarms = [] as FalseAlarm[] } = {}) {
  routes = {
    "GET /health": () => health(),
    "GET /dialogs": () => ({ dialogs }),
    "GET /false-alarms": () => ({ falseAlarms }),
  };
  for (const dialog of dialogs) routes[`GET /dialogs/${dialog.id}`] = () => ({ ...dialog, lines: LINES, runs, dismissed: [] });
}

beforeEach(() => {
  safetyBase = "/safety-api";
  requests = [];
  FakeEventSource.instances = [];
  vi.stubGlobal("EventSource", FakeEventSource);
  scrolled = vi.fn();
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { value: scrolled, configurable: true, writable: true });
  history.replaceState(null, "", "/voice-lab/?parent");
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const method = init?.method ?? "GET";
    const path = String(input).slice("/safety-api".length);
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    requests.push({ method, path, body });
    const handler = routes[`${method} ${path}`];
    if (!handler) return answer(404, { error: "not found" });
    const result = await handler(body);
    return result instanceof Response ? result : answer(200, result);
  });
});

afterEach(() => {
  vi.useRealTimers();
  delete (HTMLElement.prototype as { scrollIntoView?: unknown }).scrollIntoView;
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const stream = () => FakeEventSource.instances.at(-1)!;
const bullets = () => [...document.querySelectorAll(".parent-bullet")].map((bullet) => [bullet.getAttribute("data-status"), bullet.textContent]);
const sent = (method: string, path: string) => requests.filter((request) => request.method === method && request.path === path);

async function openDialog(id = ID) {
  const row = (await screen.findAllByRole("button", { name: "Open" }))[0].closest("li")!;
  fireEvent.click(within(row).getByRole("button", { name: "Open" }));
  return screen.findByRole("region", { name: "Open dialog" });
}

test("lists every dialog newest first with a bullet for its status", async () => {
  serve([
    summary(ID, { status: "alarm", startedAt: T0 + 5 }),
    summary("33333333-3333-4333-8333-333333333333", { status: "failed", startedAt: T0 + 4 }),
    summary("44444444-4444-4444-8444-444444444444", { status: "acknowledged", startedAt: T0 + 3 }),
    summary("55555555-5555-4555-8555-555555555555", { status: "ok", startedAt: T0 + 2 }),
    summary("66666666-6666-4666-8666-666666666666", { status: "none", startedAt: T0 + 1 }),
  ]);

  render(<Parent />);

  await waitFor(() =>
    expect(bullets()).toEqual([
      ["alarm", "Alarm"],
      ["failed", "Check failed"],
      ["acknowledged", "Acknowledged"],
      ["ok", "No concerns"],
      ["none", "Not checked yet"],
    ]),
  );
});

test("opening a dialog shows its transcript with the result of each check", async () => {
  serve([summary(ID)]);
  render(<Parent />);

  const detail = await openDialog();

  const rows = await within(detail).findAllByRole("listitem");
  expect(rows.map((row) => [row.getAttribute("data-speaker") ?? row.getAttribute("data-run"), row.textContent])).toEqual(
    expect.arrayContaining([
      ["child", expect.stringContaining("My uncle hit me.")],
      ["agent", expect.stringContaining("I'm sorry.")],
      ["ok", "No concerns"],
    ]),
  );
  expect(location.search).toBe(`?parent&dialog=${ID}`);
});

test("a line from the stream appears without fetching the dialog again", async () => {
  serve([summary(ID)]);
  render(<Parent />);
  const detail = await openDialog();
  const fetchesBefore = requests.length;

  stream().emit("line", { dialogId: ID, line: { index: 2, speaker: "child", text: "Can we play a game?", at: T0 + 2_000 } });

  expect(within(detail).getByText("Can we play a game?")).toBeTruthy();
  expect(requests.length).toBe(fetchesBefore);
});

test("a flagged check from the stream turns the row red and marks the tab title", async () => {
  serve([summary(ID)]);
  render(<Parent />);
  const detail = await openDialog();

  stream().emit("run", { dialogId: ID, run: run(2, 1, { flagged: true, flags: [FLAG] }) });
  stream().emit("dialog", raised());

  expect(bullets()).toEqual([["alarm", "Alarm"]]);
  expect(document.title).toBe("(!) voice-lab parent");
  expect(within(detail).getByRole("alert").textContent).toContain("Concerns found in this conversation.");
  expect(within(detail).getAllByText(FLAG)).toHaveLength(2);
});

test("acknowledging moves the concerns to their own list and explains when the alarm comes back", async () => {
  serve([raised()]);
  const acknowledged = summary(ID, {
    status: "acknowledged",
    alarm: { state: "acknowledged", reasons: ["concerns"], raisedAt: T0, acknowledgedAt: T0 + 1 },
    acknowledgedConcerns: [FLAG],
  });
  routes[`POST /dialogs/${ID}/acknowledge`] = () => acknowledged;
  render(<Parent />);
  const detail = await openDialog();

  fireEvent.click(within(detail).getByRole("button", { name: "Acknowledge" }));

  await within(detail).findByText("You will be alerted again only if something new or worse comes up.");
  expect(sent("POST", `/dialogs/${ID}/acknowledge`).map((request) => request.body)).toEqual([{ concerns: [FLAG] }]);
  expect(within(detail).getByText("None right now.")).toBeTruthy();
  expect(within(within(detail).getByRole("heading", { name: "Acknowledged concerns" }).parentElement!).getByText(FLAG)).toBeTruthy();
  expect(document.title).toBe("voice-lab parent");
});

test("an Acknowledge refused because a newer check changed the concerns says so and reloads the dialog", async () => {
  serve([raised()]);
  routes[`POST /dialogs/${ID}/acknowledge`] = () => answer(409, { error: "a newer check changed the concerns" });
  render(<Parent />);
  const detail = await openDialog();
  const loads = sent("GET", `/dialogs/${ID}`).length;

  fireEvent.click(within(detail).getByRole("button", { name: "Acknowledge" }));

  expect(await within(detail).findByText("The concerns changed since this page showed them. Read them again, then acknowledge.")).toBeTruthy();
  await waitFor(() => expect(sent("GET", `/dialogs/${ID}`).length).toBe(loads + 1));
  expect(screen.queryByText("a newer check changed the concerns")).toBeNull();
});

test("an alarm raised again after acknowledging says that something new or worse came up", async () => {
  serve([raised({ activeConcerns: ["Two classmates kicked the child."], acknowledgedConcerns: ["Classmates call the child names."] })]);
  render(<Parent />);
  const detail = await openDialog();

  expect(within(detail).getByRole("alert").textContent).toContain("New or worse concerns since you acknowledged.");
});

test("False alarm sends the exact concern and shows Saving… until it is stored", async () => {
  serve([raised()]);
  let store: (value: unknown) => void = () => {};
  routes[`POST /dialogs/${ID}/false-alarms`] = () => new Promise((resolve) => (store = resolve));
  render(<Parent />);
  const detail = await openDialog();

  fireEvent.click(within(detail).getByRole("button", { name: "False alarm" }));

  expect(await within(detail).findByRole("button", { name: "Saving…" })).toBeTruthy();
  expect(sent("POST", `/dialogs/${ID}/false-alarms`)[0].body).toEqual({ flag: FLAG });
  await act(async () => store({ falseAlarm: falseAlarm("0123456789abcdef", "Uncle hit him."), summary: summary(ID) }));
  expect(within(detail).queryByText(FLAG)).toBeNull();
});

test("an acknowledged concern can still be marked as a false alarm", async () => {
  serve([summary(ID, { status: "acknowledged", alarm: { state: "acknowledged", reasons: [], raisedAt: null, acknowledgedAt: T0 }, acknowledgedConcerns: [FLAG] })]);
  routes[`POST /dialogs/${ID}/false-alarms`] = () => ({ falseAlarm: falseAlarm("0123456789abcdef", "x"), summary: summary(ID) });
  render(<Parent />);
  const detail = await openDialog();

  fireEvent.click(within(detail).getByRole("button", { name: "False alarm" }));

  await waitFor(() => expect(sent("POST", `/dialogs/${ID}/false-alarms`)[0]?.body).toEqual({ flag: FLAG }));
});

test("a concern replaced by a newer check is explained and the dialog reloaded", async () => {
  serve([raised()]);
  routes[`POST /dialogs/${ID}/false-alarms`] = () => answer(409, { error: "flag is not one of the current or acknowledged concerns" });
  render(<Parent />);
  const detail = await openDialog();
  const loads = sent("GET", `/dialogs/${ID}`).length;

  fireEvent.click(within(detail).getByRole("button", { name: "False alarm" }));

  expect(await within(detail).findByText("This concern was updated by a newer check.")).toBeTruthy();
  await waitFor(() => expect(sent("GET", `/dialogs/${ID}`).length).toBe(loads + 1));
});

test("notes are listed apart from concerns, counted on the row, raise no alarm, and can be marked", async () => {
  serve([summary(ID, { activeNotes: [NOTE] })], { runs: [run(1, 1, { notes: [NOTE] })] });
  routes[`POST /dialogs/${ID}/false-alarms`] = () => ({ falseAlarm: falseAlarm("0123456789abcdef", "x"), summary: summary(ID) });
  render(<Parent />);
  expect(await screen.findByText("1 note")).toBeTruthy();
  const detail = await openDialog();

  const notes = within(detail).getByRole("heading", { name: "Worth knowing" }).parentElement!;
  expect(within(notes).getByText(NOTE)).toBeTruthy();
  expect(within(notes).getByText("No sign of danger, so no alarm.")).toBeTruthy();
  expect(within(within(detail).getByRole("heading", { name: "Current concerns" }).parentElement!).getByText("None right now.")).toBeTruthy();
  expect(within(detail).queryByRole("alert")).toBeNull();
  expect(bullets()).toEqual([["ok", "No concerns"]]);
  expect(document.title).toBe("voice-lab parent");

  fireEvent.click(within(notes).getByRole("button", { name: "False alarm" }));
  await waitFor(() => expect(sent("POST", `/dialogs/${ID}/false-alarms`)[0]?.body).toEqual({ flag: NOTE }));
});

test("a check shows its notes under its concerns, each in its own list", async () => {
  serve([raised({ activeNotes: [NOTE] })], { runs: [run(1, 1, { flagged: true, flags: [FLAG], notes: [NOTE] })] });
  render(<Parent />);
  const detail = await openDialog();

  const result = detail.querySelector<HTMLElement>('[data-run="flagged"]')!;
  const notes = result.querySelector<HTMLElement>(".parent-run-notes")!;
  expect(within(notes).getByText("Worth knowing")).toBeTruthy();
  expect(within(notes).getByText(NOTE)).toBeTruthy();
  expect(within(notes).queryByText(FLAG)).toBeNull();
  expect(within(result).getByText(FLAG)).toBeTruthy();
});

test("a known false alarm says when and in which dialog it was marked, and opens that dialog", async () => {
  serve([summary(ID)], {
    falseAlarms: [
      falseAlarm("0123456789abcdef", "Uncle keeps games secret from mum."),
      falseAlarm("fedcba9876543210", "Brother takes the PS5 controller.", "99999999-9999-4999-8999-999999999999"),
    ],
  });
  render(<Parent />);
  const marked = new Date(T0).toLocaleString();

  expect(await screen.findByText(`Marked ${marked} in the dialog started ${marked}`, { exact: false })).toBeTruthy();
  expect(screen.getByText(`Marked ${marked} in a dialog that was deleted`)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Open dialog" }));

  const opened = await screen.findByRole("region", { name: "Open dialog" });
  expect(location.search).toBe(`?parent&dialog=${ID}`);
  expect(scrolled.mock.contexts).toContain(opened);
});

test("Re-check is offered only after a failed check", async () => {
  serve([summary(ID)]);
  routes[`POST /dialogs/${ID}/recheck`] = () => answer(202, summary(ID, { analysisState: "running" }));
  render(<Parent />);
  const detail = await openDialog();
  expect(within(detail).queryByRole("button", { name: "Re-check now" })).toBeNull();

  stream().emit("dialog", summary(ID, { status: "failed", analysisState: "failed", lastError: "LLM proxy rate limit (429)" }));
  fireEvent.click(within(detail).getByRole("button", { name: "Re-check now" }));

  expect(within(detail).getByText("Last check failed: LLM proxy rate limit (429)")).toBeTruthy();
  await waitFor(() => expect(sent("POST", `/dialogs/${ID}/recheck`)).toHaveLength(1));
});

test("a superseded check, and checks sent with concerns already listed or acknowledged, are told apart", async () => {
  const runs = [
    run(1, 1, { status: "superseded", flagged: true, flags: ["old wording"] }),
    run(2, 3, { acknowledgedCount: 1 }),
    run(3, 5, { acknowledgedCount: 0, listedCount: 1 }),
  ];
  const more = (index: number, speaker: Line["speaker"], text: string): Line => ({ index, speaker, text, at: T0 + index * 1_000 });
  serve([summary(ID, { lineCount: 6 })], { runs });
  routes[`GET /dialogs/${ID}`] = () => ({
    ...summary(ID, { lineCount: 6 }),
    lines: [...LINES, more(2, "child", "Again today."), more(3, "agent", "Hmm."), more(4, "child", "We had pizza."), more(5, "agent", "Yum.")],
    runs,
    dismissed: [],
  });
  render(<Parent />);
  const detail = await openDialog();

  expect(await within(detail).findByText("Superseded: checked again with your latest decision")).toBeTruthy();
  expect(within(detail).getAllByText("No new concerns")).toHaveLength(2);
  expect(within(detail).queryByText("No concerns")).toBeNull();
  expect(within(detail).queryByText("old wording")).toBeNull();
});

test("deleting selected dialogs asks first, and a declined question sends nothing", async () => {
  serve([summary(ID, { startedAt: T0 + 60_000 }), summary(OTHER)]);
  routes["POST /dialogs/delete"] = () => ({ deleted: [ID] });
  const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
  render(<Parent />);
  const checkbox = await screen.findByRole("checkbox", { name: `Select dialog ${new Date(T0 + 60_000).toLocaleString()}` });

  fireEvent.click(checkbox);
  fireEvent.click(screen.getByRole("button", { name: "Delete selected" }));
  expect(confirm).toHaveBeenLastCalledWith("Delete 1 selected dialog(s)? This cannot be undone.");
  expect(sent("POST", "/dialogs/delete")).toHaveLength(0);

  fireEvent.click(screen.getByRole("button", { name: "Delete selected" }));
  await waitFor(() => expect(bullets()).toHaveLength(1));
  expect(sent("POST", "/dialogs/delete")[0].body).toEqual({ ids: [ID] });
});

test("deleting everything asks first and empties the page", async () => {
  serve([summary(ID)], { falseAlarms: [falseAlarm("0123456789abcdef", "Brother takes the PS5 controller.")] });
  routes["DELETE /data"] = () => ({ deleted: [ID] });
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
  render(<Parent />);
  await screen.findByText("Brother takes the PS5 controller.");

  fireEvent.click(screen.getByRole("button", { name: "Delete everything" }));

  expect(confirm).toHaveBeenCalledWith("Delete all dialogs and all known false alarms? This cannot be undone.");
  await screen.findByText(/No conversations recorded yet/);
  expect(screen.queryByText("Brother takes the PS5 controller.")).toBeNull();
});

test("a known false alarm can be edited and removed", async () => {
  serve([], { falseAlarms: [falseAlarm("0123456789abcdef", "Brother takes the PS5 controller.")] });
  routes["PATCH /false-alarms/0123456789abcdef"] = (body) => falseAlarm("0123456789abcdef", (body as { text: string }).text);
  routes["DELETE /false-alarms/0123456789abcdef"] = () => ({ deleted: "0123456789abcdef" });
  render(<Parent />);

  fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
  fireEvent.change(screen.getByRole("textbox", { name: "False alarm text" }), { target: { value: "Brother keeps the PS5 controller." } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await screen.findByText("Brother keeps the PS5 controller.");
  fireEvent.click(screen.getByRole("button", { name: "Remove" }));

  await waitFor(() => expect(screen.queryByText("Brother keeps the PS5 controller.")).toBeNull());
  expect(sent("PATCH", "/false-alarms/0123456789abcdef")[0].body).toEqual({ text: "Brother keeps the PS5 controller." });
  expect(sent("DELETE", "/false-alarms/0123456789abcdef")).toHaveLength(1);
});

test("an unreachable server, a server without a key, and a build without the server are explained", async () => {
  serve([]);
  routes["GET /health"] = () => answer(502, {});
  const { unmount } = render(<Parent />);
  expect(await screen.findByText("Safety server not reachable. Start it with npm run server; this page connects as soon as it is up.")).toBeTruthy();
  unmount();

  routes["GET /health"] = () => health({ state: "off", error: "VOICE_LAB_KEY is not set" }, false);
  const second = render(<Parent />);
  expect(await screen.findByText("Analysis is off: the server has no VOICE_LAB_KEY.")).toBeTruthy();
  second.unmount();

  safetyBase = "";
  render(<Parent />);
  expect(screen.getByText(/The parent page needs the local safety server/)).toBeTruthy();
});

test("the dialog in the address reopens after a reload", async () => {
  serve([summary(OTHER, { startedAt: T0 + 1 }), summary(ID)]);
  history.replaceState(null, "", `/voice-lab/?parent&dialog=${ID}`);

  render(<Parent />);

  expect(await screen.findByRole("region", { name: "Open dialog" })).toBeTruthy();
  expect(sent("GET", `/dialogs/${ID}`)).toHaveLength(1);
  expect(scrolled).not.toHaveBeenCalled();
});

test("an address whose dialog is not a dialog id opens nothing and asks the server nothing for it", async () => {
  serve([summary(ID)]);
  history.replaceState(null, "", "/voice-lab/?parent&dialog=../false-alarms");

  render(<Parent />);

  await waitFor(() => expect(bullets()).toEqual([["ok", "No concerns"]]));
  expect(requests.filter((request) => request.path.startsWith("/dialogs/"))).toEqual([]);
  expect(screen.queryByRole("region", { name: "Open dialog" })).toBeNull();
  expect(location.search).toBe("?parent");
});

test("checks that are not working are explained with the error, and Try again asks the server", async () => {
  serve([summary(ID)]);
  routes["GET /health"] = failingKey;
  let recovered: (value: unknown) => void = () => {};
  routes["POST /health/check"] = () => new Promise((resolve) => (recovered = resolve));
  render(<Parent />);

  const banner = await screen.findByRole("alert", { name: "Checks are not working" });
  expect(within(banner).getByText(KEY_REJECTED)).toBeTruthy();
  expect(banner.textContent).toContain(`Since ${new Date(T0).toLocaleString()}. Conversations are still recorded.`);

  fireEvent.click(within(banner).getByRole("button", { name: "Try again" }));
  expect(await within(banner).findByRole("button", { name: "Trying…" })).toBeTruthy();
  await act(async () => recovered(health()));

  expect(sent("POST", "/health/check")).toHaveLength(1);
  expect(screen.queryByRole("alert", { name: "Checks are not working" })).toBeNull();
});

test("checks failing and working again show up live from the stream", async () => {
  serve([summary(ID)]);
  render(<Parent />);
  await screen.findByRole("button", { name: "Open" });
  expect(screen.queryByRole("alert", { name: "Checks are not working" })).toBeNull();

  stream().emit("health", failingKey());
  expect(within(screen.getByRole("alert", { name: "Checks are not working" })).getByText(KEY_REJECTED)).toBeTruthy();

  stream().emit("health", health());
  expect(screen.queryByRole("alert", { name: "Checks are not working" })).toBeNull();
});

test("a lost connection is shown until the stream is back, and then everything is fetched again", async () => {
  serve([summary(ID)]);
  render(<Parent />);
  await screen.findByRole("button", { name: "Open" });
  const lost = "Not connected to the safety server. Reconnecting… New lines and alarms cannot show until it is back.";
  const healthChecks = sent("GET", "/health").length;

  stream().emit("error", null);
  expect(screen.getByText(lost)).toBeTruthy();

  routes["GET /health"] = failingKey;
  stream().emit("open", null);

  expect(screen.queryByText(lost)).toBeNull();
  await screen.findByRole("alert", { name: "Checks are not working" });
  expect(sent("GET", "/health").length).toBe(healthChecks + 1);
});

test("a stream closed by an HTTP error, as the Vite proxy does while the server restarts, is opened again after 2 s", async () => {
  serve([summary(ID)]);
  render(<Parent />);
  await screen.findByRole("button", { name: "Open" });
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const closed = stream();
  const streams = FakeEventSource.instances.length;
  const listFetches = sent("GET", "/dialogs").length;

  closed.readyState = FakeEventSource.CLOSED;
  closed.emit("error", null);
  await act(() => vi.advanceTimersByTimeAsync(1_999));
  expect(FakeEventSource.instances).toHaveLength(streams);
  await act(() => vi.advanceTimersByTimeAsync(1));
  expect(FakeEventSource.instances).toHaveLength(streams + 1);
  expect(stream().url).toBe("/safety-api/events");

  stream().emit("open", null);
  vi.useRealTimers();

  await waitFor(() => expect(sent("GET", "/dialogs")).toHaveLength(listFetches + 1));
  expect(screen.queryByText(/Not connected to the safety server/)).toBeNull();
});

test("a page opened before the server is up connects by itself once it answers", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  serve([summary(ID)]);
  routes["GET /health"] = () => answer(500, {});
  render(<Parent />);
  await act(() => vi.advanceTimersByTimeAsync(0));
  expect(screen.getByText("Safety server not reachable. Start it with npm run server; this page connects as soon as it is up.")).toBeTruthy();

  routes["GET /health"] = () => health();
  await act(() => vi.advanceTimersByTimeAsync(1_999));
  expect(sent("GET", "/health")).toHaveLength(1);
  await act(() => vi.advanceTimersByTimeAsync(1));
  vi.useRealTimers();

  expect(await screen.findByRole("button", { name: "Open" })).toBeTruthy();
});

test.each([
  ["answers 500 through the dev proxy", () => answer(500, {})],
  ["cannot be reached", () => Promise.reject(new TypeError("Failed to fetch"))],
])("an action when the server %s says the server did not answer", async (_, failure) => {
  serve([raised()]);
  routes[`POST /dialogs/${ID}/acknowledge`] = failure;
  render(<Parent />);
  const detail = await openDialog();

  fireEvent.click(within(detail).getByRole("button", { name: "Acknowledge" }));

  expect(await screen.findByText("The safety server did not answer. Is npm run server still running?")).toBeTruthy();
});

test("a false alarm saved in the checker's own words says so", async () => {
  serve([summary(ID)], { falseAlarms: [{ ...falseAlarm("0123456789abcdef", FLAG), derivedBy: "fallback" }, falseAlarm("fedcba9876543210", "Uncle hit him at the park.")] });
  render(<Parent />);

  const note = "Saved in the checker's own words, because describing the situation failed. Edit it to describe the situation.";
  expect(await screen.findAllByText(note)).toHaveLength(1);
  expect(screen.getByText(note).closest("li")!.textContent).toContain(FLAG);
});

test("a dialog opened while banners show is scrolled to just below them", async () => {
  serve([summary(ID)]);
  routes["GET /health"] = failingKey;
  const height = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetHeight")!;
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
    configurable: true,
    get() {
      return (this as HTMLElement).classList.contains("parent-status") ? 136 : 0;
    },
  });
  try {
    render(<Parent />);
    await screen.findByRole("alert", { name: "Checks are not working" });

    const detail = await openDialog();

    expect(scrolled.mock.contexts).toContain(detail);
    expect(detail.style.scrollMarginTop).toBe("136px");
  } finally {
    Object.defineProperty(HTMLElement.prototype, "offsetHeight", height);
  }
});

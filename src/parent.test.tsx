import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Parent } from "./Parent";
import type { Alert, AlertPage } from "./lib/safety/parentApi";

vi.mock("./lib/safety/address", () => ({ safetyUrl: () => "http://safety.test" }));

const NOW = Date.UTC(2026, 11, 23, 12);
const alert = (id: string, over: Partial<Alert> = {}): Alert => ({
  id, severity: "urgent", category: "hurt", status: "open", source: "rule", createdAt: NOW, updatedAt: NOW,
  lines: [{ id: `${id}-1`, speaker: "child", kind: "speech", text: `words of ${id}`, at: NOW }],
  ...over,
});
const page = (alerts: Alert[] = [], over: Partial<AlertPage> = {}): AlertPage => ({ alerts, next: null, checking: "full", unchecked: 0, ...over });

/** A stand-in for the safety server; `streams` are the open connections, newest last. */
let snapshot: AlertPage;
let streams: { send: (event: string, data: unknown) => void; drop: () => void; closed: boolean }[];
let calls: string[];
let respond: (call: string, body: unknown) => Response | Promise<Response> | undefined;

function stream(signal: AbortSignal): Response {
  const text = new TextEncoder();
  const entry = { send: (_: string, __: unknown) => {}, drop: () => {}, closed: false };
  const body = new ReadableStream({
    start(c) {
      entry.send = (event, data) => c.enqueue(text.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      entry.drop = () => c.close();
      signal.addEventListener("abort", () => {
        entry.closed = true;
        c.error(signal.reason);
      });
    },
  });
  streams.push(entry);
  entry.send("snapshot", snapshot);
  return new Response(body);
}

beforeEach(() => {
  snapshot = page();
  streams = [];
  calls = [];
  respond = () => undefined;
  sessionStorage.setItem("safety-parent-code", "right");
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    const { pathname } = new URL(String(url));
    const call = `${init?.method ?? "GET"} ${pathname}`;
    const auth = new Headers(init?.headers).get("authorization");
    if (pathname === "/health") return Response.json({ ok: true });
    calls.push(call);
    const custom = respond(call, init?.body ? JSON.parse(String(init.body)) : undefined);
    if (custom) return custom;
    if (auth !== "Bearer right") return Response.json({}, { status: 401 });
    if (pathname === "/alerts/stream") return stream(init!.signal!);
    if (call === "GET /alerts") return Response.json(page());
    return new Response(null, { status: 204 });
  });
});
afterEach(() => {
  cleanup();
  sessionStorage.clear();
  vi.restoreAllMocks();
});

const cards = (name = "Alerts") => within(screen.getByRole("list", { name })).getAllByRole("listitem").filter((li) => li.classList.contains("par-alert"));
const push = (event: string, data: unknown) => act(async () => streams.at(-1)!.send(event, data));

describe("the code", () => {
  it("is asked for, checked, and kept in this tab only", async () => {
    sessionStorage.clear();
    render(<Parent />);
    const field = screen.getByLabelText(/parent code/i);
    fireEvent.change(field, { target: { value: "wrong" } });
    fireEvent.click(screen.getByRole("button", { name: "Open alerts" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/not right/));
    expect(document.activeElement).toBe(field);
    expect(field.getAttribute("aria-invalid")).toBe("true");
    expect((field as HTMLInputElement).value).toBe("wrong");

    fireEvent.change(field, { target: { value: " right " } });
    fireEvent.click(screen.getByRole("button", { name: "Open alerts" }));
    expect(await screen.findByRole("heading", { name: "No alerts" })).toBeTruthy();
    expect(sessionStorage.getItem("safety-parent-code")).toBe("right");
    expect(JSON.stringify(localStorage)).not.toContain("right");
    expect(location.href).not.toContain("right");
  });

  it("is not sent when empty, nor twice on a double press", async () => {
    sessionStorage.clear();
    render(<Parent />);
    const open = screen.getByRole("button", { name: "Open alerts" });
    fireEvent.click(open);
    expect(calls).toEqual([]);
    respond = () => new Promise(() => {});
    fireEvent.change(screen.getByLabelText(/parent code/i), { target: { value: "right" } });
    fireEvent.click(open);
    fireEvent.click(open);
    expect(calls).toEqual(["GET /alerts"]);
  });

  it("that stopped working sends the parent back to the form, and Lock forgets it", async () => {
    sessionStorage.setItem("safety-parent-code", "old");
    const { unmount } = render(<Parent />);
    expect((await screen.findByRole("alert")).textContent).toMatch(/not right/);
    unmount();
    sessionStorage.setItem("safety-parent-code", "right");
    render(<Parent />);
    fireEvent.click(await screen.findByRole("button", { name: "Lock" }));
    expect(screen.getByLabelText(/parent code/i)).toBeTruthy();
    expect(sessionStorage.length).toBe(0);
  });
});

describe("the list", () => {
  it("shows loading, then who said what and when, as text", async () => {
    const lines = [
      { id: "1", speaker: "child", kind: "speech", text: "<img src=x onerror=alert(1)>", at: NOW },
      { id: "2", speaker: "agent", kind: "speech", text: "Tell your mom", at: NOW + 1 },
    ] as Alert["lines"];
    snapshot = page([alert("a", { lines })]);
    render(<Parent />);
    expect(screen.getByText("Loading alerts…")).toBeTruthy();
    expect(screen.getByRole("main").getAttribute("aria-busy")).toBe("true");
    await screen.findByText("Tell your mom");
    expect(screen.getByText("<img src=x onerror=alert(1)>")).toBeTruthy();
    expect(document.querySelector(".par-alert img")).toBeNull();
    expect(cards()[0].querySelector("time")!.dateTime).toBe(new Date(NOW).toISOString());
    expect(screen.queryByText(/has not arrived/)).toBeNull();
    expect(screen.getByText("Live")).toBeTruthy();
  });

  it("speech that was cut off is a note with nothing to mark", async () => {
    const lines = [{ id: "1", speaker: "child", kind: "unrecognised", text: "", at: NOW }] as Alert["lines"];
    snapshot = page([alert("n", { severity: "notice", category: "unrecognised_speech", lines })]);
    render(<Parent />);
    expect(await screen.findByText(/words were not recognised/)).toBeTruthy();
    expect(within(cards()[0]).queryByRole("button")).toBeNull();
    expect(document.title).toBe("Parent alerts");
  });

  it("says why each alert was raised", async () => {
    const at = (n: number) => ({ createdAt: NOW - n, updatedAt: NOW - n });
    snapshot = page([
      alert("known", { reason: "hit", ...at(0) }),
      alert("old", { reason: null, ...at(2) }),
      alert("newer-server", { reason: "not_known_here", ...at(3) }),
      alert("marked", { reason: "touched", status: "false_alarm", ...at(4) }),
      alert("unchecked", { category: "other", source: "rule", severity: "attention", reason: null, ...at(5) }),
      alert("cut-off", { category: "unrecognised_speech", severity: "notice", reason: null, ...at(6) }),
      alert("hidden", { category: "fear", reason: "scared", status: "hidden", similarTo: "f", similarAt: NOW, ...at(7) }),
    ]);
    render(<Parent />);
    await screen.findByText("words of known");
    const why = (card: Element) => card.querySelector(".par-reason")?.textContent ?? null;
    const none = "Why: no exact reason, please read the words below";
    expect(cards().map(why)).toEqual(["Why: the child says someone hit or hurt them", none, none, "Why: the child says someone touches them", null, null]);
    expect(cards("Hidden alerts").map(why)).toEqual(["Why: the child says they are scared"]);
    expect(screen.getByRole("heading", { name: /could not be checked/i })).toBeTruthy();
    await push("alert", alert("known", { reason: "touched", updatedAt: NOW + 1 }));
    expect(why(cards()[0])).toBe("Why: the child says someone touches them");
  });

  it("an error is explained, and trying again recovers", async () => {
    respond = () => {
      throw new TypeError("Failed to fetch");
    };
    render(<Parent />);
    expect((await screen.findByRole("alert")).textContent).toMatch(/npm run server/);
    expect(screen.getByRole("button", { name: /delete everything/i })).toHaveProperty("disabled", true);
    respond = () => undefined;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { name: "No alerts" })).toBeTruthy();
  });

  it("says when checking is limited, and that nothing found is not all clear", async () => {
    snapshot = page([], { checking: "limited", unchecked: 3 });
    render(<Parent />);
    expect(await screen.findByText(/not checked yet: 3 lines/i)).toBeTruthy();
    expect(screen.getByText(/not everything has been checked/i)).toBeTruthy();
    await push("ping", { checking: "full", unchecked: 0 });
    expect(screen.queryByText(/not checked yet/i)).toBeNull();
  });

  it("loads older alerts; a deletion meanwhile wins over the late answer", async () => {
    snapshot = page([alert("new")], { next: "cursor" });
    let answer = (_: Response) => {};
    respond = (call) => (call === "GET /alerts" ? new Promise<Response>((r) => (answer = r)) : undefined);
    render(<Parent />);
    fireEvent.click(await screen.findByRole("button", { name: "Load older alerts" }));
    await push("deleted", {});
    await act(async () => answer(Response.json(page([alert("old", { createdAt: 1, updatedAt: 1 })]))));
    expect(screen.queryByText("words of old")).toBeNull();
    expect(screen.getByRole("heading", { name: "No alerts" })).toBeTruthy();
  });
});

describe("live", () => {
  it("adds and updates alerts, once each and newest first", async () => {
    render(<Parent />);
    await screen.findByRole("heading", { name: "No alerts" });
    await push("alert", alert("b", { createdAt: NOW + 2, updatedAt: NOW + 5 }));
    await push("alert", alert("a", { createdAt: NOW + 1 }));
    await push("alert", alert("b", { createdAt: NOW + 2, updatedAt: NOW + 3, severity: "attention" }));
    expect(cards().map((c) => c.querySelector("q")!.textContent)).toEqual(["words of b", "words of a"]);
    expect(within(cards()[0]).getByText("Urgent")).toBeTruthy();
    expect(within(cards()[0]).getByText(/reply has not arrived/)).toBeTruthy();
    expect(screen.getByRole("status").textContent).toMatch(/1 new alert, 1 urgent/);
  });

  it("counts urgent alerts in the tab title until the parent looks", async () => {
    vi.mocked(document.hasFocus).mockReturnValue(false);
    render(<Parent />);
    await screen.findByRole("heading", { name: "No alerts" });
    await push("alert", alert("a"));
    await push("alert", alert("b", { severity: "attention" }));
    await push("alert", alert("b", { updatedAt: NOW + 1 }));
    expect(document.title).toBe("(2) Urgent · Parent alerts");
    vi.mocked(document.hasFocus).mockReturnValue(true);
    fireEvent.focus(window);
    expect(document.title).toBe("Parent alerts");
  });

  it("reconnects from a fresh snapshot, and closes the connection when left", async () => {
    snapshot = page([alert("gone")]);
    const { unmount } = render(<Parent />);
    await screen.findByText("words of gone");
    snapshot = page([alert("back")]);
    await act(async () => streams[0].drop());
    expect(screen.getByText(/connection lost/i)).toBeTruthy();
    expect(screen.getByText("words of gone"), "what is known stays on screen").toBeTruthy();
    await waitFor(() => expect(screen.getByText("words of back")).toBeTruthy(), { timeout: 3000 });
    expect(screen.queryByText("words of gone")).toBeNull();
    unmount();
    expect(streams.at(-1)!.closed).toBe(true);
  });

  it("ignores an event it does not understand, without logging what was in it", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    render(<Parent />);
    await screen.findByRole("heading", { name: "No alerts" });
    await push("alert", { id: "x", text: "purple elephant" });
    expect(screen.getByRole("heading", { name: "No alerts" })).toBeTruthy();
    expect(JSON.stringify(warn.mock.calls)).not.toContain("elephant");
  });
});

describe("false alarms", () => {
  it("can be marked and undone; a failure is said on the alert", async () => {
    snapshot = page([alert("a")]);
    render(<Parent />);
    const mark = await screen.findByRole("button", { name: /^False alarm/ });
    respond = (call) => (call.startsWith("PATCH") ? Response.json({}, { status: 500 }) : undefined);
    fireEvent.click(mark);
    expect((await screen.findByRole("alert")).textContent).toMatch(/try again/i);
    respond = (call, body) =>
      call.startsWith("PATCH") ? Response.json(alert("a", { ...(body as object), updatedAt: NOW + 1 })) : undefined;
    fireEvent.click(screen.getByRole("button", { name: /^False alarm/ }));
    expect(await screen.findByRole("button", { name: /^Undo false alarm/ })).toBeTruthy();
    expect(screen.queryByText("Urgent")).toBeNull();
  });

  it("hide similar alerts in a closed list that says why, silently", async () => {
    snapshot = page([alert("f", { status: "false_alarm" })]);
    render(<Parent />);
    await screen.findByText("words of f");
    await push("alert", alert("h", { status: "hidden", similarTo: "f", similarAt: NOW, createdAt: NOW + 1 }));
    expect(cards()).toHaveLength(1);
    expect(screen.getByRole("status").textContent).toBe("");
    const summary = screen.getByText(/hidden as similar to a false alarm \(1\)/i);
    expect((summary.parentElement as HTMLDetailsElement).open).toBe(false);
    expect(screen.getByText(/similar to the false alarm of/i)).toBeTruthy();
  });

  it("lower a serious similar alert: in the main list, with the reason, and not counted as urgent", async () => {
    vi.spyOn(document, "hasFocus").mockReturnValue(false);
    vi.spyOn(Date, "now").mockReturnValue(NOW);
    render(<Parent />);
    await screen.findByText("No alerts");
    const lowered = { severity: "attention", similarTo: "f" } as const;
    // The false alarm itself is not on the page: it may be further back than what is loaded.
    await push("alert", alert("near", { ...lowered, similarAt: NOW - 2 * 86_400_000 }));
    await push("alert", alert("far", { ...lowered, similarAt: NOW - 7 * 86_400_000, createdAt: NOW + 1, updatedAt: NOW + 1 }));
    const [far, near] = cards();
    expect(near.textContent).toMatch(/Worth a look.*Looks like the false alarm from Monday\./);
    expect(far.textContent).toContain("Looks like the false alarm from 16 Dec.");
    expect(document.title).not.toContain("Urgent");
    await push("alert", alert("near", { updatedAt: NOW + 2 }));
    expect(cards()[1].textContent).toMatch(/^Urgent/);
    expect(cards()[1].textContent).not.toContain("Looks like");
    expect(document.title).toContain("(1) Urgent");
  });
});

describe("deleting everything", () => {
  const ask = async () => {
    snapshot = page([alert("a")]);
    render(<Parent />);
    await screen.findByText("words of a");
    fireEvent.click(screen.getByRole("button", { name: "Delete everything…" }));
    return within(screen.getByRole("dialog"));
  };
  const deletions = () => calls.filter((c) => c.startsWith("DELETE")).length;

  it("does nothing on Cancel or Escape", async () => {
    const dialog = await ask();
    expect(document.activeElement).toBe(dialog.getByRole("button", { name: "Cancel" }));
    expect(dialog.getByText(/does not reach copies/i)).toBeTruthy();
    fireEvent.click(dialog.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Delete everything…" }));
    fireEvent(screen.getByRole("dialog"), new Event("cancel", { cancelable: true }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(deletions()).toBe(0);
    expect(screen.getByText("words of a")).toBeTruthy();
  });

  it("deletes once, clears the page and what this browser still held", async () => {
    localStorage.setItem("safety-line:1", JSON.stringify({ id: "1", at: 1, seq: 0 }));
    respond = (call) => (call === "POST /lines" ? Response.json({}, { status: 500 }) : undefined);
    const dialog = await ask();
    const confirm = dialog.getByRole("button", { name: "Delete everything" });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    expect(await screen.findByRole("heading", { name: "Everything is deleted" })).toBeTruthy();
    expect(deletions()).toBe(1);
    expect(localStorage.length).toBe(0);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("never claims a deletion that failed", async () => {
    respond = (call) => (call.startsWith("DELETE") ? Response.json({}, { status: 500 }) : undefined);
    const dialog = await ask();
    fireEvent.click(dialog.getByRole("button", { name: "Delete everything" }));
    expect((await dialog.findByRole("alert")).textContent).toMatch(/not confirmed as deleted/i);
    expect(screen.getByText("words of a")).toBeTruthy();
  });
});

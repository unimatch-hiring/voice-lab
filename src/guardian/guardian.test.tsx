import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Conversation, ConversationNode, KidView } from "../../server/contract";
import { ConversationTree } from "./ConversationTree";
import { GuardianPage } from "./GuardianPage";
import { createGuardianApi, GuardianApiError, type GuardianApi } from "./guardianApi";

afterEach(() => {
  cleanup();
  sessionStorage.clear();
});

const node = (id: string, branchId: string, text: string, at: number, extra: Partial<ConversationNode> = {}): ConversationNode => ({
  id, conversationId: "c1", parentNodeId: null, branchId, speaker: "kid", text, at,
  sentiment: { label: "positive", score: 0.5 }, topics: ["dogs"], important: false, ...extra,
});

const conv: Conversation = {
  id: "c1", kidId: "k1", deviceId: "d", currentBranchId: "b2", marks: [],
  summary: { text: "", pinned: [], foldedNodeIds: [], updatedAt: 0 },
  createdAt: 0, updatedAt: 0,
  branches: [
    { id: "b1", parentBranchId: null, forkNodeId: null, reason: "root", topics: ["dogs"], createdAt: 0 },
    { id: "b2", parentBranchId: "b1", forkNodeId: "n1", reason: "topic-shift", topics: ["space"], createdAt: 1 },
  ],
  nodes: [
    node("n1", "b1", "I love my dog", 1),
    node("n2", "b2", "Tell me about Mars", 2, { forgottenByKid: { at: 3 } }),
  ],
};

function props(over = {}) {
  return {
    conversation: conv, onDelete: vi.fn().mockResolvedValue({ deleted: 1, rules: [] }), onUnmark: vi.fn(),
    readKey: () => Promise.resolve("key"), ...over,
  };
}

describe("guardianApi", () => {
  it("sends the bearer token and the JSON body", async () => {
    const fetchFn = vi.fn().mockResolvedValue(new Response(JSON.stringify({ kids: [] }), { status: 200 }));
    const api = createGuardianApi({ baseUrl: "http://x", fetch: fetchFn, getToken: () => "tok" });
    await api.listKids();
    const [url, init] = fetchFn.mock.calls[0];
    expect(url).toBe("http://x/api/kids");
    expect(init.headers.authorization).toBe("Bearer tok");
  });

  it("throws an error carrying the server's ApiError code", async () => {
    const fetchFn = vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: "bad-age" }), { status: 400 }));
    const api = createGuardianApi({ baseUrl: "http://x", fetch: fetchFn });
    await expect(api.listKids()).rejects.toMatchObject({ code: "bad-age", status: 400 });
    await expect(api.listKids()).rejects.toBeInstanceOf(GuardianApiError);
  });
});

describe("ConversationTree", () => {
  it("lists the topics oldest first and opens the current one", () => {
    render(<ConversationTree {...props()} />);
    const rows = within(screen.getByRole("list", { name: "Topics" })).getAllByRole("button");
    expect(rows.map((r) => r.dataset.testid)).toEqual(["topic-b1", "topic-b2"]);
    expect(screen.getByTestId("topic-b2").getAttribute("aria-current")).toBe("true");
    expect(screen.getByTestId("node-n2")).toBeTruthy();
    expect(screen.queryByTestId("node-n1")).toBeNull();
  });

  it("shows a topic's own messages when its row is clicked, and flags what the kid forgot", () => {
    render(<ConversationTree {...props()} />);
    expect(within(screen.getByTestId("node-n2")).getByText(/forgotten by the kid/)).toBeTruthy();
    fireEvent.click(screen.getByTestId("topic-b1"));
    expect(within(screen.getByTestId("node-n1")).queryByText(/forgotten by the kid/)).toBeNull();
    expect(screen.queryByTestId("node-n2")).toBeNull();
  });

  it("deletes a selected message after an inline confirmation, asking the agent to avoid it", async () => {
    const p = props();
    render(<ConversationTree {...p} />);
    fireEvent.click(screen.getByTestId("topic-b1"));
    fireEvent.click(within(screen.getByTestId("node-n1")).getByRole("checkbox", { name: /select message/i }));
    expect(screen.getByText("1 message selected")).toBeTruthy();
    fireEvent.click(screen.getByLabelText(/also ask the agent/i));
    fireEvent.click(screen.getByRole("button", { name: "Delete selected" }));
    expect(p.onDelete).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(p.onDelete).toHaveBeenCalledWith([{ type: "node", nodeId: "n1" }], true));
  });

  it("selects a whole topic, its messages read-only, not avoided by default", async () => {
    const p = props();
    render(<ConversationTree {...p} />);
    fireEvent.click(screen.getByRole("checkbox", { name: "Select whole topic" }));
    const n2 = within(screen.getByTestId("node-n2")).getByRole("checkbox") as HTMLInputElement;
    expect(n2.checked && n2.disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Delete selected" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(p.onDelete).toHaveBeenCalledWith([{ type: "branch", branchId: "b2" }], false));
  });

  it("shows an earlier mark as selected and clearing it unmarks", () => {
    const p = props({ conversation: { ...conv, marks: [{ id: "m1", target: { type: "node", nodeId: "n1" }, repeatable: true, at: 5 }] } });
    render(<ConversationTree {...p} />);
    fireEvent.click(screen.getByTestId("topic-b1"));
    const box = within(screen.getByTestId("node-n1")).getByRole("checkbox") as HTMLInputElement;
    expect(box.checked).toBe(true);
    fireEvent.click(box);
    expect(p.onUnmark).toHaveBeenCalledWith("m1");
  });

  it("deletes earlier marks and reports what was deleted and the rules added", async () => {
    const p = props({
      conversation: { ...conv, marks: [{ id: "m1", target: { type: "node", nodeId: "n1" }, repeatable: true, at: 5 }] },
      onDelete: vi.fn().mockResolvedValue({ deleted: 1, rules: ["Avoid dogs"] }),
    });
    render(<ConversationTree {...p} />);
    fireEvent.click(screen.getByRole("button", { name: "Delete selected" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(await screen.findByText("Avoid dogs")).toBeTruthy();
    expect(p.onDelete).toHaveBeenCalledWith([], false);
    expect(screen.getByText(/Deleted 1 message · 1 new rule for the agent/)).toBeTruthy();
  });
});

const kid: KidView = {
  id: "k1", linkToken: "tok123", hasPassword: true, subInstructions: [], createdAt: 0,
  profile: { name: "Mia", age: 8, sentiment: { likes: [], dislikes: [], sensitiveTopics: [] } },
};

function fakeApi(over: Partial<GuardianApi> = {}): GuardianApi {
  return {
    signin: vi.fn().mockResolvedValue({ token: "T", parent: { id: "p", email: "a@b.c" } }),
    signup: vi.fn(),
    listKids: vi.fn().mockResolvedValue({ kids: [kid] }),
    createKid: vi.fn().mockResolvedValue({ kid }),
    conversations: vi.fn().mockResolvedValue({ conversations: [] }),
    ...over,
  } as unknown as GuardianApi;
}

describe("GuardianPage", () => {
  it("signs in, keeps the token in sessionStorage and lists the kids with their link", async () => {
    const api = fakeApi();
    render(<GuardianPage api={api} />);
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "a@b.c" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "pw" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

    expect(await screen.findByText("Mia, age 8")).toBeTruthy();
    expect(api.signin).toHaveBeenCalledWith("a@b.c", "pw");
    expect(sessionStorage.getItem("guardian.token")).toBe("T");
    expect(screen.getByText(`${location.origin}${location.pathname}?kid=tok123`)).toBeTruthy();
  });

  it("rejects an age outside 6-12 in the form without calling the server", async () => {
    sessionStorage.setItem("guardian.token", "T");
    const api = fakeApi();
    render(<GuardianPage api={api} />);
    await screen.findByText("Mia, age 8");
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Bo" } });
    fireEvent.change(screen.getByLabelText(/^Age/), { target: { value: "13" } });
    fireEvent.click(screen.getByRole("button", { name: "Create kid" }));
    expect(screen.getByRole("alert").textContent).toMatch(/between 6 and 12/);
    expect(api.createKid).not.toHaveBeenCalled();
  });

  it("signs out and drops the token", async () => {
    sessionStorage.setItem("guardian.token", "T");
    render(<GuardianPage api={fakeApi()} />);
    await screen.findByText("Mia, age 8");
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(sessionStorage.getItem("guardian.token")).toBeNull();
    expect(screen.getByText("Guardian sign in")).toBeTruthy();
  });
});

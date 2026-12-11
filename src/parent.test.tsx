import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi, type MockInstance } from "vitest";
import { Parent } from "./Parent";

const MEMORY = "https://memory.test";
const fact = (id: number, text: string, priority = 1, core = false) => ({
  id,
  text,
  priority,
  core,
  createdAt: "2026-12-01T10:00:00.000Z",
});
const FACTS = [fact(1, "Has a cat named Biscuit"), fact(2, "Is seven years old", 1, true)];

let deleteStatus = 204;
let patchStatus = 200;
let fetchMock: MockInstance<typeof fetch>;

beforeEach(() => {
  deleteStatus = 204;
  patchStatus = 200;
  vi.stubEnv("VITE_MEMORY_URL", MEMORY);
  vi.stubEnv("VITE_VIBE_TOKEN", "");
  history.replaceState(null, "", "/?parent&child=mia");
  fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    if (init?.method === "DELETE") return new Response(null, { status: deleteStatus });
    if (init?.method === "PATCH") {
      // Like the server: the fact with the delta applied.
      const id = Number(String(input).split("/").pop());
      const { delta } = JSON.parse(String(init.body)) as { delta: number };
      const saved = FACTS.find((f) => f.id === id)!;
      return Response.json({ ...saved, priority: saved.priority + delta }, { status: patchStatus });
    }
    return Response.json(FACTS);
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  history.replaceState(null, "", "/");
});

const deletes = () =>
  fetchMock.mock.calls.filter(([, init]) => init?.method === "DELETE");

const removeButton = (text: string) => screen.getByRole("button", { name: `Remove "${text}"` });

test("shows the child's saved facts, without any Worker token", async () => {
  render(<Parent />);

  expect(await screen.findByText("Has a cat named Biscuit")).toBeTruthy();
  expect(screen.getByText("Is seven years old")).toBeTruthy();
  expect(screen.getByRole("heading").textContent).toContain("mia");
  expect(String(fetchMock.mock.calls[0][0])).toBe(`${MEMORY}/children/mia/facts`);
  expect(screen.queryByLabelText(/token/i)).toBeNull();
});

test("cancelling the confirmation removes nothing", async () => {
  vi.spyOn(window, "confirm").mockReturnValue(false);
  render(<Parent />);

  await screen.findByText(FACTS[0].text);

  fireEvent.click(removeButton(FACTS[0].text));

  expect(window.confirm).toHaveBeenCalled();
  expect(deletes()).toHaveLength(0);
  expect(screen.getByText(FACTS[0].text)).toBeTruthy();
});

test("a confirmed removal deletes that fact on the server and drops it from the list", async () => {
  vi.spyOn(window, "confirm").mockReturnValue(true);
  render(<Parent />);
  await screen.findByText(FACTS[0].text);

  fireEvent.click(removeButton(FACTS[0].text));

  await waitFor(() => expect(screen.queryByText(FACTS[0].text)).toBeNull());
  expect(deletes().map(([url]) => String(url))).toEqual([`${MEMORY}/children/mia/facts/1`]);
  expect(screen.getByText(FACTS[1].text)).toBeTruthy();
});

test("a failed removal keeps the fact and says so", async () => {
  deleteStatus = 500;
  vi.spyOn(window, "confirm").mockReturnValue(true);
  render(<Parent />);
  await screen.findByText(FACTS[0].text);

  fireEvent.click(removeButton(FACTS[0].text));

  expect((await screen.findByRole("alert")).textContent).toMatch(/could not remove/i);
  expect(screen.getByText(FACTS[0].text)).toBeTruthy();
});

test("with no facts saved it says so", async () => {
  fetchMock.mockResolvedValue(new Response("[]", { status: 200 }));
  render(<Parent />);

  expect(await screen.findByText(/nothing saved yet/i)).toBeTruthy();
});

test("an unreachable memory server is reported, not shown as an empty list", async () => {
  fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
  render(<Parent />);

  expect((await screen.findByRole("alert")).textContent).toMatch(/could not reach the memory server/i);
  expect(screen.queryByText(/nothing saved yet/i)).toBeNull();
});

test("without a memory server configured it explains how to set one, and fetches nothing", async () => {
  vi.stubEnv("VITE_MEMORY_URL", "");
  render(<Parent />);

  expect(screen.getByText(/memory is not configured/i).textContent).toContain("VITE_MEMORY_URL");
  expect(screen.queryByText(/nothing saved yet/i)).toBeNull();
  expect(fetchMock).not.toHaveBeenCalled();
});

const patches = () => fetchMock.mock.calls.filter(([, init]) => init?.method === "PATCH");
const priorityOf = (text: string) => screen.getByLabelText(`Priority of "${text}"`).textContent;
const listedTexts = () =>
  screen.getAllByRole("listitem").map((li) => li.querySelector(".parent-text")?.firstChild?.textContent);

test("raising a fact sends +1 to the server and shows the saved priority", async () => {
  render(<Parent />);
  await screen.findByText(FACTS[0].text);

  fireEvent.click(screen.getByRole("button", { name: `Raise "${FACTS[0].text}"` }));

  await waitFor(() => expect(priorityOf(FACTS[0].text)).toBe("2"));
  expect(String(patches()[0][0])).toBe(`${MEMORY}/children/mia/facts/1`);
  expect(JSON.parse(String(patches()[0][1]?.body))).toEqual({ delta: 1 });

  fireEvent.click(screen.getByRole("button", { name: `Lower "${FACTS[0].text}"` }));
  await waitFor(() => expect(JSON.parse(String(patches()[1][1]?.body))).toEqual({ delta: -1 }));
});

test("a failed priority change keeps the old number and says so", async () => {
  patchStatus = 500;
  render(<Parent />);
  await screen.findByText(FACTS[0].text);

  fireEvent.click(screen.getByRole("button", { name: `Raise "${FACTS[0].text}"` }));

  expect((await screen.findByRole("alert")).textContent).toMatch(/could not change the priority/i);
  expect(priorityOf(FACTS[0].text)).toBe("1");
});

test("name and age are always used and have no priority buttons", async () => {
  render(<Parent />);
  await screen.findByText(FACTS[1].text);

  expect(screen.queryByRole("button", { name: `Raise "${FACTS[1].text}"` })).toBeNull();
  expect(screen.getByText("always used")).toBeTruthy();
});

test("the list is in the agent's order, and facts past the top ten are marked unused", async () => {
  const many = [
    ...Array.from({ length: 11 }, (_, i) => fact(10 + i, `Likes thing ${i}`, 1)),
    fact(30, "Plays chess", 5),
    fact(31, "Is called Mia", -2, true),
  ];
  fetchMock.mockResolvedValue(Response.json(many));
  render(<Parent />);
  await screen.findByText("Plays chess");

  const order = listedTexts();
  expect(order.slice(0, 2)).toEqual(["Is called Mia", "Plays chess"]);
  expect(order.at(-1), "the oldest of the equals is last").toBe("Likes thing 0");
  expect(screen.getAllByText(/not used now/)).toHaveLength(2);
});

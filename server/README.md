# Child memory server

Remembers facts about a child between conversations — "Has a cat named Biscuit", "Is seven
years old" — so the agent can pick up where it left off.

The ElevenLabs agent has no tools (we have no access to its dashboard), so the agent never
talks to this server itself. The browser does:

1. **Session start** — the page loads the child's facts and appends some of them to the
   persona prompt it already sends as an override (`withMemory` in
   [`src/lib/memory.ts`](../src/lib/memory.ts)): the name and age, plus the 10 facts with
   the highest priority (see [Priority](#priority)). `src/lib/persona.ts` stays as it is.
2. **During the session** — the page keeps what the child and the agent said.
3. **Session end** (stop button, or the agent hanging up) — one LLM call through the
   Worker's proxy (`openai/gpt-4o-mini`) reads the conversation and the facts loaded at
   start (all of them, not only the 10 in the prompt), and replies
   `{"add": [{text, core}], "remove": [ids], "mentioned": [ids]}`. The page POSTs the new
   facts here, DELETEs the removed ones and raises the mentioned ones by 1. A session in
   which the child never spoke makes no call.

The server only stores; it has no LLM key and never sees a conversation.

### What the extractor saves

The rules are the `EXTRACT_PROMPT` in [`src/lib/memory.ts`](../src/lib/memory.ts):

- Facts about the child worth keeping: name, age, family, pets, friends, likes and
  dislikes, hobbies, plans, worries. Only what the child said or confirmed.
- Only new facts; a reworded known fact is skipped.
- One short third-person sentence each, in the language the child spoke.
- The child's name (or what they like to be called) and age are each saved as a fact of
  their own and marked `core`; a fact that only mentions the name is not core. A new name or
  age replaces the old one, so there is only ever one of each.

### Priority

Every fact has a priority: any whole number, negative included. A new fact starts at 1.

- **Automatically:** +1 for each conversation in which the child talks about the fact again,
  however often they mention it in that conversation. The agent bringing it up does not count.
- **By the parent:** the − and + buttons on the parent page, ±1 per click.
- Both move the same number, and nothing ever lowers it on its own.
- **What goes into the prompt:** every core fact (name, age), then the 10 highest-priority
  others; between equal priorities the newest wins. The 10 is `PROMPT_FACTS` in
  [`src/lib/memory.ts`](../src/lib/memory.ts), a code constant the parent cannot change.

### Forgetting by voice

The child says "forget that I have a dog" or "forget everything". The agent's prompt tells
it to just agree; the actual removal happens in the same end-of-session call:

- Requests are matched by meaning; "forget everything" removes every fact.
- If it is unclear which fact was meant, nothing is removed.
- Only ids of facts loaded at start can be removed, and a reply that is not exactly the
  expected JSON changes nothing, so a confused model cannot delete facts.
- Something the child said and asked to forget in the same conversation is never saved.
- The parent is not notified. A child can re-add a fact later just by saying it again.

A separate Node process with zero dependencies: `node:http` and `node:sqlite` only.
TypeScript runs through Node's own type stripping, so there is no build step.

## Run

Node 24 or later.

```sh
cd server
npm start        # http://localhost:8790
npm test         # node:test, in-memory database
```

Then start the frontend with the server's address:

```sh
VITE_MEMORY_URL=http://localhost:8790 npm run dev
# open http://localhost:5173/voice-lab/?child=mia
```

`?child=` picks whose facts are used; without it they go to `default`. Without
`VITE_MEMORY_URL` the frontend behaves exactly as it did before memory existed.

## Parent page

`http://localhost:5173/voice-lab/?parent&child=mia` (with `VITE_MEMORY_URL` set as above)
lists what is saved about that child, in the order the agent uses them, with − / + for the
priority and a Remove button on each fact. Name and age say "always used"; facts below the
top 10 say "not used now". It talks only to
this server, so it needs no Worker token; without `VITE_MEMORY_URL` it says how to set it.

Each Remove asks for confirmation first. Facts are loaded when a conversation starts, so a
removal or a priority change takes effect from the child's **next** conversation;
one already running keeps what it loaded.

## Configuration

| Env | Default | |
|---|---|---|
| `PORT` | `8790` | |
| `DB_PATH` | `server/data/memory.db` | SQLite file; the directory is created. `server/data/` is git-ignored |
| `ALLOWED_ORIGINS` | none | comma-separated exact origins allowed by CORS, e.g. `https://<user>.github.io`. `http://localhost:<port>` and `http://127.0.0.1:<port>` are always allowed |

## API

| | |
|---|---|
| `GET /children/:childId/facts` | `200` `[{id, text, priority, core, createdAt}]`, highest priority first, newest first between equals; `[]` for a child never seen |
| `POST /children/:childId/facts` | body `{facts: (string \| {text, core?})[]}` → `201` with the facts actually added; a plain string is not core |
| `PATCH /children/:childId/facts/:id` | body `{delta: integer}` (at most ±1000) → `200` with the fact; adds `delta` to its priority; `404` if that child has no such fact |
| `DELETE /children/:childId/facts/:id` | `204`; `404` if that child has no fact with that id (another child's id included); `400` if the id is not a whole number |

`childId` is URL-decoded and must be 1–64 characters. A POST trims each fact and skips
empty ones and any that the child already has, comparing case- and whitespace-insensitively.
At most 50 facts of at most 300 characters per POST; anything else is `400`. Unknown paths
are `404`.

A request from an origin that is not allowed gets `403` and no CORS headers. Requests with no
`Origin` (curl, scripts) are not browser requests and are let through.

## When nothing is saved

Saving happens after the conversation ends, so a failure never shows on the page. Look at:

- **The browser console**, filtered on `[memory]`: whether the session ended with words from
  the child, the extractor's raw reply and what was made of it, and a warning for a failed
  model call or a write the server refused.
- **This server's output**: one JSON line per write (`POST`, `PATCH`, `DELETE`) with its
  status, and one per refused origin.

The server does not reload changed code; restart it after pulling changes.

## Not built yet, on purpose

- **No auth**, on the server or the parent page. Anybody who can reach the server can read,
  write and delete any child's facts; the child id is a name, not a secret. Run it on
  localhost or a private network only.
- **No editing** of facts, and no child picker on the parent page. Removal is a hard delete.
- **No transcripts** are stored — only the extracted facts.
- **Facts are lost if the tab closes** before the session ends: extraction runs when the
  session stops or disconnects, not on page unload.
- **The Deepgram backup engine has no memory**: it neither loads nor saves facts.
- **Priorities never go down on their own**: an early favourite stays in the top 10 until
  the parent lowers it.
- **Facts saved before priorities existed** start at 1 and are not marked core, even a name
  or age; the columns are added to an old database on start.
- **No defence against prompt injection**: what the child says goes to the extractor as is,
  and saved facts go into the agent's prompt as is.
- **The server listens on all interfaces**, so anyone on the same network can reach it
  (see "No auth" above).
- **A child id longer than 64 characters** is refused by the server; the conversation then
  runs without memory and the parent page says the server is unreachable.

# Dimensions

Diátaxis form: none; this is the index of the four pages below.

A dimension is one way of cutting the same repository: what runs where, which code does what, which things the code passes around, and what a person can do. Every entry on a dimension page has an id, and the pages point at each other by id, so a question that starts in one dimension can be followed into the others.

| Page | Form | What it answers | Id prefix |
|---|---|---|---|
| [architecture.md](architecture.md) | explanation | What runs where, how the pieces talk, the trust boundaries, the deployment and the constraints, with why | `ARC-n` |
| [modules.md](modules.md) | reference | Each code module: its job, its surface, what it depends on and must not import, the tests that cover it | `MOD-n` |
| [entities.md](entities.md) | reference | Each domain entity and data type: fields, where it is defined, who creates and uses it, its lifecycle, where it is stored | `ENT-n` |
| [features.md](features.md) | reference | Each capability a person can use: who, how reached, which modules and entities, which tests, its limits | `FEA-n` |

## How the ids connect

- A feature (`FEA`) lists the modules (`MOD`) and entities (`ENT`) that carry it.
- A module lists the entities it owns (`ENT`) and the runtime piece it is part of (`ARC`).
- An entity names the module that defines it (`MOD`).
- An architecture entry (`ARC`) lists the modules (`MOD`) of each piece.

Ids are stable: never reused, never renumbered. A new entry takes the next number in its prefix. Entries appear in id order on their page.

## Other documents

The topic docs go deeper on one area each; the dimension pages link to them instead of repeating them: [conventions](../conventions.md), [pipeline](../pipeline.md), [mouth](../mouth.md), [deploy](../deploy.md), [worker README](../../worker/README.md).

One thing has four names in the code: the interview key (`ENT-9`) is also called the client token, the access token and the vibe token.

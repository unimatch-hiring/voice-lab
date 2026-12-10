import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");

/** Pre-existing production modules above the 350 LOC SRP ceiling, frozen at G-1. */
const LEGACY_LOC_ALLOWLIST = new Set<string>([
  "src/App.tsx",
  "src/lib/pipeline/deepgramSession.ts",
  "worker/index.js",
]);

/** Pre-existing non-pipeline src/lib imports from src/scene/* frozen at G-1. */
const LEGACY_SCENE_LIB_ALLOWLIST = new Set<string>([
  "src/scene/Mouth.tsx -> src/lib/mouthFrame.ts",
  "src/scene/Mouth.tsx -> src/lib/mouthFrames.ts",
  "src/scene/Mouth.tsx -> src/lib/mouthLevel.ts",
  "src/scene/Mouth.tsx -> src/lib/mouthShape.ts",
]);

/** Pre-existing type-system escapes in production TS modules, frozen at G-1. */
const LEGACY_STRICTNESS_ALLOWLIST = new Set<string>();

const ALLOWED_RUNTIME_DEPS = ["@elevenlabs/client", "react", "react-dom"];
const MAX_PROD_LOC = 350;

function listFiles(dirRel: string, extensions: RegExp): string[] {
  const dirAbs = path.join(REPO_ROOT, dirRel);
  const out: string[] = [];
  const walk = (curAbs: string, curRel: string) => {
    for (const entry of readdirSync(curAbs, { withFileTypes: true })) {
      if (entry.name.startsWith(".") || entry.name === "node_modules" || entry.name === "dist") continue;
      const nextAbs = path.join(curAbs, entry.name);
      const nextRel = `${curRel}/${entry.name}`;
      if (entry.isDirectory()) {
        walk(nextAbs, nextRel);
      } else if (extensions.test(entry.name)) {
        out.push(nextRel);
      }
    }
  };
  walk(dirAbs, dirRel);
  return out.sort();
}

function isTestOrDecl(relPath: string): boolean {
  return /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(relPath) || relPath.endsWith(".d.ts");
}

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:\\])\/\/.*$/gm, "$1");
}

function parseRuntimeImports(source: string): string[] {
  const clean = stripComments(source);
  const specifiers: string[] = [];
  const staticRe = /(?:^|\n)\s*import\s+(?!type\b)(?:[\s\S]*?\s+from\s+)?["']([^"']+)["']/g;
  for (const match of clean.matchAll(staticRe)) specifiers.push(match[1]);
  const reexportRe = /(?:^|\n)\s*export\s+(?!type\b)\{[^}]*\}\s+from\s+["']([^"']+)["']/g;
  for (const match of clean.matchAll(reexportRe)) specifiers.push(match[1]);
  const exportAllRe = /(?:^|\n)\s*export\s+\*\s+from\s+["']([^"']+)["']/g;
  for (const match of clean.matchAll(exportAllRe)) specifiers.push(match[1]);
  const dynRe = /\bimport\(\s*["']([^"']+)["']\s*\)/g;
  for (const match of clean.matchAll(dynRe)) specifiers.push(match[1]);
  return specifiers;
}

function resolveRelativeImport(fromRel: string, spec: string, knownFiles: Set<string>): string | null {
  if (!spec.startsWith(".")) return null;
  const base = path.posix.normalize(path.posix.join(path.posix.dirname(fromRel), spec));
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    `${base}.js`,
    `${base}.mjs`,
    `${base}/index.ts`,
    `${base}/index.tsx`,
    `${base}/index.js`,
  ];
  for (const cand of candidates) {
    if (knownFiles.has(cand)) return cand;
  }
  return null;
}

const ALL_PROD_FILES = [
  ...listFiles("src", /\.[jt]sx?$/),
  ...listFiles("worker", /\.[cm]?js$/),
  ...listFiles("server", /\.[cm]?js$/),
].filter((f) => !isTestOrDecl(f));

describe("ATL invariants", () => {
  test("1. src/scene/* never imports src/lib/pipeline/*, worker/*, server/*, or @elevenlabs/client", () => {
    const known = new Set(ALL_PROD_FILES);
    const sceneProd = ALL_PROD_FILES.filter((f) => f.startsWith("src/scene/"));
    const violations: string[] = [];
    const allowedDirectLib = new Set(["src/lib/types.ts", "src/lib/events.ts"]);

    for (const file of sceneProd) {
      const text = readFileSync(path.join(REPO_ROOT, file), "utf8");
      const allSpecs = [
        ...parseRuntimeImports(text),
        ...[...stripComments(text).matchAll(/import\s+type\s+[\s\S]*?\s+from\s+["']([^"']+)["']/g)].map((m) => m[1]),
      ];

      for (const spec of allSpecs) {
        if (spec === "@elevenlabs/client" || spec.startsWith("@elevenlabs/")) {
          violations.push(`${file} -> ${spec}`);
          continue;
        }
        const resolved = resolveRelativeImport(file, spec, known);
        if (!resolved) continue;
        if (
          resolved.startsWith("src/lib/pipeline/") ||
          resolved.startsWith("worker/") ||
          resolved.startsWith("server/")
        ) {
          violations.push(`${file} -> ${resolved}`);
        } else if (resolved.startsWith("src/lib/") && !allowedDirectLib.has(resolved)) {
          const edge = `${file} -> ${resolved}`;
          if (!LEGACY_SCENE_LIB_ALLOWLIST.has(edge)) {
            violations.push(edge);
          }
        }
      }
    }

    expect(violations).toEqual([]);
  });

  test("2. package.json runtime dependencies remain strictly within the approved baseline", () => {
    const pkg = JSON.parse(readFileSync(path.join(REPO_ROOT, "package.json"), "utf8")) as {
      dependencies?: Record<string, string>;
    };
    const deps = Object.keys(pkg.dependencies ?? {}).sort();
    expect(deps).toEqual([...ALLOWED_RUNTIME_DEPS].sort());
  });

  test("3. production modules stay at or below 350 LOC (outside frozen G-1 allowlist)", () => {
    const oversized: string[] = [];
    for (const file of ALL_PROD_FILES) {
      const lines = readFileSync(path.join(REPO_ROOT, file), "utf8").split("\n").length;
      if (lines > MAX_PROD_LOC && !LEGACY_LOC_ALLOWLIST.has(file)) {
        oversized.push(`${file} (${lines} LOC)`);
      }
    }
    expect(oversized).toEqual([]);
  });

  test("4. production runtime import graph across src/, worker/, and server/ is acyclic", () => {
    const known = new Set(ALL_PROD_FILES);
    const graph = new Map<string, string[]>();

    for (const file of ALL_PROD_FILES) {
      const text = readFileSync(path.join(REPO_ROOT, file), "utf8");
      const targets = parseRuntimeImports(text)
        .map((spec) => resolveRelativeImport(file, spec, known))
        .filter((resolved): resolved is string => resolved !== null);
      graph.set(file, targets);
    }

    const state = new Map<string, "visiting" | "done">();
    const cycles: string[] = [];

    const visit = (node: string, stack: string[]) => {
      const st = state.get(node);
      if (st === "done") return;
      if (st === "visiting") {
        const idx = stack.indexOf(node);
        cycles.push([...stack.slice(idx), node].join(" -> "));
        return;
      }
      state.set(node, "visiting");
      for (const next of graph.get(node) ?? []) {
        visit(next, [...stack, node]);
      }
      state.set(node, "done");
    };

    for (const file of ALL_PROD_FILES) {
      visit(file, []);
    }

    expect(cycles).toEqual([]);
  });

  test("5. production code contains no hardcoded secrets or sensitive variable logging", () => {
    const scanFiles = [...ALL_PROD_FILES, ...listFiles("scripts", /\.[cm]?[jt]s$/).filter((f) => !isTestOrDecl(f))];
    const secretRe = /\b(?:sk-(?:proj-|ant-)?[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{30,})\b|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/;
    const sensitiveLogRe = /\bconsole\.(?:log|warn|error|info|debug)\([^;\n]*\b(?:token|secret|password|apiKey|api_key|adminToken|SLACK_BOT_TOKEN|ELEVENLABS_API_KEY|OPENROUTER_API_KEY|DEEPGRAM_API_KEY)\b/;

    const hits: string[] = [];
    for (const file of scanFiles) {
      const raw = readFileSync(path.join(REPO_ROOT, file), "utf8");
      if (secretRe.test(raw)) hits.push(`hardcoded-secret:${file}`);
      const clean = stripComments(raw);
      for (const line of clean.split("\n")) {
        if (sensitiveLogRe.test(line)) {
          hits.push(`sensitive-log:${file}:${line.trim()}`);
        }
      }
    }

    expect(hits).toEqual([]);
  });

  test("6. TypeScript strictness flags stay enabled and zero new type-system escapes appear", () => {
    const tsconfig = JSON.parse(readFileSync(path.join(REPO_ROOT, "tsconfig.json"), "utf8")) as {
      compilerOptions?: { strict?: boolean; noFallthroughCasesInSwitch?: boolean };
    };
    expect(tsconfig.compilerOptions?.strict).toBe(true);
    expect(tsconfig.compilerOptions?.noFallthroughCasesInSwitch).toBe(true);

    const tsProd = ALL_PROD_FILES.filter((f) => f.startsWith("src/") && /\.tsx?$/.test(f));
    const escapes: string[] = [];
    const escapeRe = /(:\s*any\b|\bas\s+any\b|@ts-ignore\b|@ts-nocheck\b)/;

    for (const file of tsProd) {
      const raw = readFileSync(path.join(REPO_ROOT, file), "utf8");
      const lines = raw.split("\n");
      for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i];
        const cleanLine = stripComments(line);
        if (/@ts-ignore\b|@ts-nocheck\b/.test(line) || escapeRe.test(cleanLine)) {
          const hit = `${file}:${i + 1}`;
          if (!LEGACY_STRICTNESS_ALLOWLIST.has(hit)) escapes.push(hit);
        }
      }
    }

    expect(escapes).toEqual([]);
  });
});

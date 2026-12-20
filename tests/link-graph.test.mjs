import test from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";

const ROOT = process.cwd();
const SOURCE_EXTENSIONS = new Set([".html", ".js", ".mjs", ".css"]);
const APP_ENTRYPOINTS = [
  "ploskost_dorabotka_interactions_v11.html",
  "appearance.html",
  "ploskost_editor_v12.html",
  "ploskost_editor_v12_navigation_v3.html"
];

async function walk(dir, out = []) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.name === ".git" || entry.name === "node_modules") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) await walk(full, out);
    else if (SOURCE_EXTENSIONS.has(path.extname(entry.name))) out.push(full);
  }
  return out;
}

function cleanSpecifier(raw) {
  return raw.split(/[?#]/, 1)[0].replaceAll("\\", "/");
}

function isExternal(value) {
  return !value || value.startsWith("#") || value.startsWith("//") ||
    /^[a-z][a-z\d+.-]*:/i.test(value) ||
    (!value.startsWith("./") && !value.startsWith("../") && !value.startsWith("/"));
}

function localReferences(file, source) {
  const refs = [];
  const add = (kind, raw) => {
    if (isExternal(raw)) return;
    const specifier = cleanSpecifier(raw);
    if (!specifier) return;
    refs.push({ kind, specifier });
  };

  if (/\.(?:mjs|js)$/i.test(file)) {
    for (const match of source.matchAll(/\b(?:import|export)\s+(?:[\s\S]*?\s+from\s*)?["']([^"']+)["']/g)) {
      add("module", match[1]);
    }
    for (const match of source.matchAll(/\bimport\s*\(\s*["']([^"']+)["']\s*\)/g)) {
      add("dynamic-module", match[1]);
    }
  }

  if (/\.html$/i.test(file)) {
    for (const match of source.matchAll(/<script\b[^>]*?\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi)) add("script", match[1]);
    for (const match of source.matchAll(/<link\b[^>]*?\bhref\s*=\s*["']([^"']+)["'][^>]*>/gi)) add("stylesheet-or-link", match[1]);
    for (const match of source.matchAll(/<(?:img|source)\b[^>]*?\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi)) add("media", match[1]);
    for (const match of source.matchAll(/\burl\(\s*["']?([^)"']+)["']?\s*\)/gi)) add("asset", match[1].trim());
  }

  if (/\.css$/i.test(file)) {
    for (const match of source.matchAll(/url\(\s*["']?([^)"']+)["']?\s*\)/gi)) add("asset", match[1].trim());
    for (const match of source.matchAll(/@import\s+["']([^"']+)["']/gi)) add("stylesheet", match[1]);
  }

  return refs;
}

async function resolveLocal(fromFile, specifier, knownFiles) {
  const absolute = path.resolve(path.dirname(fromFile), specifier);
  const relative = path.relative(ROOT, absolute).split(path.sep).join("/");
  if (!relative || relative.startsWith("../") || path.isAbsolute(relative)) return null;
  if (knownFiles.has(relative)) return relative;
  try {
    const info = await stat(absolute);
    if (info.isFile()) return relative;
    if (info.isDirectory()) {
      for (const candidate of ["index.html", "index.js", "index.mjs"]) {
        const indexPath = path.join(absolute, candidate);
        try {
          if ((await stat(indexPath)).isFile()) return path.relative(ROOT, indexPath).split(path.sep).join("/");
        } catch {}
      }
    }
  } catch {}
  return null;
}

function findCycles(graph) {
  const done = new Set();
  const active = new Set();
  const stack = [];
  const cycles = [];
  function visit(node) {
    if (active.has(node)) {
      const start = stack.indexOf(node);
      cycles.push([...stack.slice(start), node]);
      return;
    }
    if (done.has(node)) return;
    active.add(node);
    stack.push(node);
    for (const next of graph.get(node) || []) visit(next);
    stack.pop();
    active.delete(node);
    done.add(node);
  }
  for (const node of graph.keys()) visit(node);
  return cycles;
}

test("Граф файлов: все локальные зависимости разрешаются", async () => {
  const files = await walk(ROOT);
  const knownFiles = new Set(files.map(file => path.relative(ROOT, file).split(path.sep).join("/")));
  const graph = new Map();
  const missing = [];

  for (const absolute of files) {
    const from = path.relative(ROOT, absolute).split(path.sep).join("/");
    const source = await readFile(absolute, "utf8");
    const edges = [];
    for (const ref of localReferences(from, source)) {
      const target = await resolveLocal(absolute, ref.specifier, knownFiles);
      if (!target) {
        missing.push({ from, kind: ref.kind, target: ref.specifier });
      } else {
        edges.push(target);
      }
    }
    graph.set(from, [...new Set(edges)]);
  }

  assert.deepEqual(missing, [], "Найдены локальные подключения на отсутствующие файлы");
  const cycles = findCycles(graph);
  assert.deepEqual(cycles, [], "Найдены циклические зависимости файлов");

  const reachable = new Set();
  function mark(file) {
    if (reachable.has(file) || !graph.has(file)) return;
    reachable.add(file);
    for (const child of graph.get(file)) mark(child);
  }
  for (const entry of APP_ENTRYPOINTS) mark(entry);

  const runtimeSources = [...knownFiles].filter(file =>
    /^(?:core\/|tests\/)?[^/]+(?:\.mjs|\.js)$/.test(file) ||
    /^(?:core\/|tests\/).+\.(?:mjs|js)$/.test(file)
  );
  const unreachable = runtimeSources.filter(file => !reachable.has(file));

  console.log("\n[Ploskost link graph]");
  console.log("Entry points:", APP_ENTRYPOINTS.join(", "));
  console.log("Resolved files:", graph.size);
  console.log("Resolved edges:", [...graph.values()].reduce((sum, edges) => sum + edges.length, 0));
  console.log("Unreachable JS/MJS candidates (review only):", unreachable.length ? unreachable.join(", ") : "none");
  console.log("Note: unreachable does not mean dead; tests, tools and dynamically loaded files may be intentional.");

  assert.ok(graph.has("ploskost_dorabotka_interactions_v11.html"), "Не найден канонический редактор v11");
  assert.ok(graph.has("appearance.html"), "Не найдена страница оформления");
});

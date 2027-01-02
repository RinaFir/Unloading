import path from "node:path";

const ROOT = "src/scripts/";

function normalizePath(value) {
  return path.posix.normalize(value.replaceAll("\\", "/")).replace(/^\.\//, "");
}

function layerOf(file) {
  const name = normalizePath(file);
  if (name === "src/scripts/app-v11.mjs") return { layer: "composition-root" };
  if (name.startsWith(ROOT + "utils/")) return { layer: "utils" };
  if (name.startsWith(ROOT + "model/")) return { layer: "model" };
  const match = name.match(/^src\\/scripts\\/features\\/([^/]+)\\//);
  if (match) return { layer: "features", feature: match[1] };
  return null;
}

function isExternal(value) {
  return !value || value.startsWith("#") || value.startsWith("//") ||
    /^[a-z][a-z\\d+.-]*:/i.test(value) ||
    (!value.startsWith("./") && !value.startsWith("../") && !value.startsWith("/"));
}

function getImports(source) {
  const result = [];
  for (const match of source.matchAll(/\\b(?:import|export)\\s+(?:[\\s\\S]*?\\s+from\\s*)?["']([^"']+)["']/g)) {
    result.push({ specifier: match[1], kind: "module-import" });
  }
  for (const match of source.matchAll(/\\bimport\\s*\\(\\s*["']([^"']+)["']\\s*\\)/g)) {
    result.push({ specifier: match[1], kind: "dynamic-import" });
  }
  return result;
}

function resolveImport(from, specifier, knownFiles) {
  const base = normalizePath(path.posix.join(path.posix.dirname(from), specifier));
  if (!base.startsWith(ROOT)) return null;
  const candidates = path.posix.extname(base)
    ? [base]
    : [base, base + ".mjs", base + ".js", base + "/index.mjs", base + "/index.js"];
  return candidates.find(candidate => knownFiles.has(candidate)) ?? null;
}

function findCycles(graph) {
  const done = new Set(), active = new Set(), stack = [], cycles = [];
  function visit(file) {
    if (active.has(file)) {
      const start = stack.indexOf(file);
      cycles.push([...stack.slice(start), file]);
      return;
    }
    if (done.has(file)) return;
    active.add(file);
    stack.push(file);
    for (const target of graph.get(file) ?? []) visit(target);
    stack.pop();
    active.delete(file);
    done.add(file);
  }
  for (const file of graph.keys()) visit(file);
  return cycles;
}

export function analyzeModuleArchitecture(input) {
  const entries = input instanceof Map ? [...input.entries()] : Object.entries(input ?? {});
  const files = new Map(entries.map(([file, source]) => [normalizePath(file), String(source)]));
  const knownFiles = new Set(files.keys());
  const graph = new Map();
  const issues = [];

  for (const [file, source] of files) {
    if (!file.startsWith(ROOT) || !/\\.(?:mjs|js)$/i.test(file)) continue;
    const from = layerOf(file);
    if (!from) {
      issues.push({ type: "unclassified-module", from: file, message: "Модуль не относится к разрешённому слою" });
      graph.set(file, []);
      continue;
    }
    const dependencies = [];
    for (const entry of getImports(source)) {
      if (isExternal(entry.specifier)) continue;
      const target = resolveImport(file, entry.specifier, knownFiles);
      if (!target) {
        issues.push({ type: "missing-local-import", from: file, target: entry.specifier, message: "Не разрешается локальный импорт: " + entry.specifier });
        continue;
      }
      dependencies.push(target);
      const to = layerOf(target);
      if (!to) {
        issues.push({ type: "unclassified-dependency", from: file, target, message: "Импортируемый модуль не относится к разрешённому слою" });
        continue;
      }
      let allowed = from.layer === "composition-root";
      if (from.layer === "utils") allowed = to.layer === "utils";
      if (from.layer === "model") allowed = to.layer === "model" || to.layer === "utils";
      if (from.layer === "features") {
        allowed = to.layer === "model" || to.layer === "utils" ||
          (to.layer === "features" && to.feature === from.feature);
      }
      if (!allowed) {
        issues.push({
          type: "forbidden-layer-import", from: file, target,
          message: "Запрещена зависимость " + from.layer + (from.feature ? "/" + from.feature : "") +
            " → " + to.layer + (to.feature ? "/" + to.feature : "")
        });
      }
    }
    graph.set(file, [...new Set(dependencies)]);
  }

  for (const cycle of findCycles(graph)) {
    issues.push({ type: "circular-import", from: cycle[0], target: cycle.at(-1), cycle, message: "Циклический импорт: " + cycle.join(" → ") });
  }
  return {
    issues,
    graph,
    stats: {
      modules: graph.size,
      imports: [...graph.values()].reduce((sum, items) => sum + items.length, 0),
      cycles: issues.filter(issue => issue.type === "circular-import").length
    }
  };
}

if (process.argv[1] && import.meta.url === new URL("file://" + path.resolve(process.argv[1])).href) {
  const { readdir, readFile } = await import("node:fs/promises");
  const files = new Map();
  async function walk(dir) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (/\\.(?:mjs|js)$/i.test(entry.name)) {
        const name = path.relative(process.cwd(), full).split(path.sep).join("/");
        files.set(name, await readFile(full, "utf8"));
      }
    }
  }
  await walk(path.resolve("src/scripts"));
  const result = analyzeModuleArchitecture(files);
  console.log("[Проверка архитектуры модулей] Модулей: " + result.stats.modules +
    "; локальных импортов: " + result.stats.imports + "; циклов: " + result.stats.cycles);
  if (result.issues.length) {
    for (const issue of result.issues) console.error("- " + issue.message + " (" + issue.from + ")");
    process.exitCode = 1;
  } else console.log("Направления зависимостей и локальные импорты корректны.");
}

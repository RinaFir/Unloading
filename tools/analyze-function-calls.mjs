import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { parse } from "acorn";
import * as walk from "acorn-walk";
import * as eslintScopeModule from "eslint-scope";
const analyzeScopes = eslintScopeModule.analyze || eslintScopeModule.default?.analyze;

const ROOT = process.cwd();
const ENTRY = "ploskost_dorabotka_interactions_v11.html";
const ACTIVE_SOURCES = new Set([
  ENTRY, "appearance.html",
  "src/scripts/features/appearance/appearance-themes.js",
  "src/scripts/features/appearance/appearance-runtime.js",
  "src/scripts/features/text-sync/text-sync-ui-v1.mjs",
  "src/scripts/app-v11.mjs",
  "src/scripts/utils/text.mjs",
  "src/scripts/utils/math.mjs",
  "src/scripts/model/connection-geometry.mjs",
  "src/scripts/model/scheme-merge.mjs",
  "src/scripts/model/legacy-scheme.mjs",
  "src/scripts/features/text-sync/scheme-text.mjs",
  "src/scripts/features/text-sync/structured-text-parser.mjs",
  "src/scripts/features/text-sync/scheme-diff.mjs",
  "src/scripts/features/import/import-parsers.mjs",
  "src/scripts/features/workspace/workspace-history.mjs",
  "src/scripts/features/canvas/viewport-controller.mjs",
  "src/scripts/features/canvas/pan-controller.mjs",
  "src/scripts/features/selection/selection-controller.mjs",
  "core/model.mjs", "core/text-sync.mjs"
]);
const EXTENSIONS = new Set([".js", ".mjs", ".html"]);
const SKIP = new Set([".git", "node_modules"]);
const normalize = p => p.split(path.sep).join("/");

async function filesUnder(dir, out = []) {
  for (const item of await readdir(dir, { withFileTypes: true })) {
    if (SKIP.has(item.name)) continue;
    const full = path.join(dir, item.name);
    if (item.isDirectory()) await filesUnder(full, out);
    else if (EXTENSIONS.has(path.extname(item.name))) out.push(full);
  }
  return out;
}

function extractScripts(html) {
  const scripts = [];
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
  for (const match of html.matchAll(re)) {
    const attrs = match[1];
    if (/\bsrc\s*=/.test(attrs)) continue;
    const body = match[2];
    if (body.trim()) scripts.push(body);
  }
  return scripts;
}

function functionLabel(node, sourceName, source) {
  const line = node.loc.start.line;
  let name = node.id?.name;
  if (!name && node.type === "VariableDeclarator" && node.id?.type === "Identifier") name = node.id.name;
  if (!name && node.type === "MethodDefinition" && node.key) name = node.key.name || node.key.value;
  if (!name && node.type === "Property" && node.key) name = node.key.name || node.key.value;
  if (!name) name = node.type === "ArrowFunctionExpression" ? "arrow" : "anonymous";
  const column = node.loc.start.column + 1;
  return { id: sourceName + ":" + line + ":" + column + ":" + name, name: String(name), file: sourceName, line, column };
}

function collectFunctions(ast, sourceName) {
  const nodes = [];
  walk.fullAncestor(ast, (node, _state, ancestors) => {
    if (/FunctionDeclaration|FunctionExpression|ArrowFunctionExpression/.test(node.type)) {
      const parent = ancestors.at(-2);
      let labelNode = node;
      if (parent?.type === "VariableDeclarator") labelNode = parent;
      else if (parent?.type === "Property" || parent?.type === "MethodDefinition") labelNode = parent;
      nodes.push({ node, label: functionLabel(labelNode, sourceName) });
    }
  });
  return nodes;
}

function resolveFunction(variable) {
  if (!variable) return null;
  for (const def of variable.defs || []) {
    if (def.node && /FunctionDeclaration|FunctionExpression|ArrowFunctionExpression/.test(def.node.type)) return def.node;
    if (def.node?.type === "VariableDeclarator" && /FunctionExpression|ArrowFunctionExpression/.test(def.node.init?.type)) return def.node.init;
    if (def.parent?.type === "VariableDeclarator" && /FunctionExpression|ArrowFunctionExpression/.test(def.parent.init?.type)) return def.parent.init;
  }
  return null;
}

function analyzeSource(source, sourceName, sourceType = "script") {
  let ast;
  try {
    ast = parse(source, { ecmaVersion: "latest", sourceType, locations: true, ranges: true, allowHashBang: true });
  } catch (error) {
    return { parseError: sourceName + ":" + error.loc?.line + ": " + error.message, functions: [], edges: [], unresolved: [] };
  }
  const functions = collectFunctions(ast, sourceName);
  const byNode = new Map(functions.map(item => [item.node, item]));
  const scopeManager = analyzeScopes(ast, {
    ecmaVersion: 2022, sourceType, optimistic: true, ignoreEval: true,
    impliedStrict: sourceType === "module"
  });
  const referenceToVariable = new Map();
  for (const scope of scopeManager.scopes) {
    for (const ref of scope.references) if (ref.resolved) referenceToVariable.set(ref.identifier, ref.resolved);
  }
  const edges = new Map();
  const unresolved = [];
  walk.fullAncestor(ast, (node, _state, ancestors) => {
    if (node.type !== "CallExpression" && node.type !== "NewExpression") return;
    const callerNode = [...ancestors].reverse().find(item => byNode.has(item));
    const caller = callerNode ? byNode.get(callerNode) : null;
    const callee = node.callee;
    if (callee.type === "Identifier") {
      const variable = referenceToVariable.get(callee);
      const targetNode = resolveFunction(variable);
      const target = targetNode && byNode.get(targetNode);
      if (target) {
        const key = caller?.label.id || sourceName + ":<top-level>";
        if (!edges.has(key)) edges.set(key, new Map());
        edges.get(key).set(target.label.id, target.label);
      } else {
        unresolved.push({ caller: caller?.label.id || sourceName + ":<top-level>", expression: callee.name, line: node.loc.start.line });
      }
    } else if (callee.type === "MemberExpression") {
      const expression = source.slice(callee.start, callee.end).replace(/\s+/g, " ");
      unresolved.push({ caller: caller?.label.id || sourceName + ":<top-level>", expression, line: node.loc.start.line, member: true });
    }
  });
  return {
    functions: functions.map(x => x.label),
    edges: [...edges.entries()].flatMap(([caller, targets]) => [...targets.values()].map(target => ({ caller, target: target.id, targetName: target.name, targetFile: target.file, targetLine: target.line }))),
    unresolved
  };
}

function renderReport(results, sourceFiles, generatedAt = "deterministic") {
  const functions = results.flatMap(r => r.functions);
  const edges = results.flatMap(r => r.edges);
  const unresolved = results.flatMap(r => r.unresolved);
  const errors = results.map(r => r.parseError).filter(Boolean);
  const byId = new Map(functions.map(fn => [fn.id, fn]));
  const incoming = new Map();
  const outgoing = new Map();
  for (const edge of edges) {
    outgoing.set(edge.caller, (outgoing.get(edge.caller) || 0) + 1);
    incoming.set(edge.target, (incoming.get(edge.target) || 0) + 1);
  }
  const lines = [
    "# Function call graph — Ploskost v11",
    "",
    "> Автоматически сформированный статический отчёт. Точка входа: `" + ENTRY + "`. ",
    "> Разрешаются вызовы идентификаторов через лексические области видимости; вызовы свойств объектов и динамические обращения перечисляются отдельно как неразрешённые.",
    "",
    "## Сводка",
    "",
    "| Метрика | Значение |",
    "|---|---:|",
    "| Проанализировано JS-фрагментов/файлов | " + results.length + " |",
    "| Файлов исходников | " + sourceFiles.length + " |",
    "| Функций и стрелочных функций | " + functions.length + " |",
    "| Разрешённых вызовов функций | " + edges.length + " |",
    "| Неразрешённых вызовов/вызовов методов | " + unresolved.length + " |",
    "| Ошибок разбора | " + errors.length + " |",
    "",
    "## Функции и входящие вызовы",
    "",
    "| Функция | Файл:строка | Входящих | Исходящих |",
    "|---|---|---:|---:|",
    ...functions.sort((a,b) => a.file.localeCompare(b.file) || a.line-b.line).map(fn =>
      "| `" + fn.name.replaceAll("|","\\|") + "` | `" + fn.file + ":" + fn.line + "` | " + (incoming.get(fn.id)||0) + " | " + (outgoing.get(fn.id)||0) + " |"
    ),
    "",
    "## Разрешённые связи вызовов",
    "",
    ...edges.sort((a,b) => a.caller.localeCompare(b.caller) || a.target.localeCompare(b.target)).map(edge => {
      const caller = byId.get(edge.caller);
      const from = caller ? caller.name + " (" + caller.file + ":" + caller.line + ")" : edge.caller;
      return "- `" + from + "` → `" + edge.targetName + "` (`" + edge.targetFile + ":" + edge.targetLine + "`)";
    }),
    "",
    "## Не разрешённые статически вызовы",
    "",
    "Вызовы методов через точку/скобки нельзя надёжно сопоставить с объявлением только по имени свойства: объект и его тип могут быть неизвестны. Их список нужен для ручной проверки.",
    "",
    ...unresolved.sort((a,b) => a.caller.localeCompare(b.caller) || a.line-b.line).map(item =>
      "- `" + item.expression + "` — " + item.caller + ", строка " + item.line
    ),
    "",
    "## Ограничения",
    "",
    "- Статический анализ не доказывает, что ветка кода выполняется во время работы.",
    "- Не разрешаются вызовы через свойства объектов, `this`, вычисляемые имена, `eval`, таймеры с динамическим кодом и вызовы, переданные как значения.",
    "- Встроенные скрипты HTML анализируются как отдельные программы; глобальные связи между разными script-тегами могут быть не сопоставлены.",
    "- Перегруженные одинаковыми именами локальные функции различаются по файлу и строке; одинаковые имена не считаются одной функцией.",
    "- Отчёт предназначен для навигации и подготовки рефакторинга, а не для автоматического удаления кода.",
    "",
    "## Ошибки разбора",
    "",
    ...(errors.length ? errors.map(e => "- " + e) : ["Нет."]),
    ""
  ];
  return lines.join("\n");
}

async function main() {
  const all = await filesUnder(ROOT);
  const sources = all.filter(file => {
    const rel = normalize(path.relative(ROOT, file));
    return ACTIVE_SOURCES.has(rel);
  });
  const results = [];
  for (const file of sources) {
    const rel = normalize(path.relative(ROOT, file));
    const source = await readFile(file, "utf8");
    if (rel.endsWith(".html")) {
      for (const [index, script] of extractScripts(source).entries()) {
        results.push(analyzeSource(script, rel + "#inline-script-" + (index + 1), "script"));
      }
    } else {
      results.push(analyzeSource(source, rel, rel.endsWith(".mjs") ? "module" : "script"));
    }
  }
  const parseErrors = results.map(result => result.parseError).filter(Boolean);
  if (parseErrors.length) throw new Error("Ошибки AST-разбора:\n" + parseErrors.join("\n"));
  const report = renderReport(results, sources.map(file => normalize(path.relative(ROOT, file))));
  const output = path.join(ROOT, "function-call-graph.md");
  if (process.argv.includes("--check")) {
    const current = await readFile(output, "utf8").catch(() => "");
    if (current !== report) {
      console.error("function-call-graph.md устарел. Выполните: node tools/analyze-function-calls.mjs --write");
      process.exitCode = 1;
    } else console.log("function-call-graph.md актуален.");
  } else {
    const { writeFile } = await import("node:fs/promises");
    await writeFile(output, report);
    console.log("Сформирован function-call-graph.md: " + report.length + " символов.");
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  await main();
}

export { analyzeSource, renderReport };

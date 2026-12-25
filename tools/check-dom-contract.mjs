import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = process.cwd();
const ENTRY = "ploskost_dorabotka_interactions_v11.html";
const RUNTIME = "src/scripts/app-v11.mjs";
const APPEARANCE_RUNTIME = "src/scripts/features/appearance/appearance-runtime.js";
const STYLESHEETS = ["src/styles/base.css","src/styles/layout/topbar.css","src/styles/components/toolbar.css","src/styles/components/viewport-controls.css","src/styles/components/workspace-readout.css","src/styles/components/connection-actions.css","src/styles/layout/workspace.css","src/styles/components/block-card.css","src/styles/features/overlays.css"];

function unique(values) {
  return [...new Set(values)];
}

function collectMatches(source, regex, group = 1) {
  return [...source.matchAll(regex)].map(match => match[group]).filter(Boolean);
}

function collectClassTokens(source) {
  return collectMatches(source, /\bclass\s*=\s*(["'\x60])([^"'\x60]*)\1/g, 2)
    .flatMap(value => value.split(/\s+/).filter(Boolean));
}

function collectCssSelectors(html, externalCss = "") {
  const styles = collectMatches(html, /<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi);
  if (externalCss) styles.push(externalCss);
  const selectors = [];
  for (const style of styles) {
    const clean = style.replace(/\/\*[\s\S]*?\*\//g, "");
    for (const match of clean.matchAll(/([^{}]+)\{[^{}]*\}/g)) {
      const prelude = match[1].trim();
      if (!prelude || prelude.startsWith("@")) continue;
      selectors.push(...prelude.split(",").map(value => value.trim()));
    }
  }
  return selectors;
}

function collectGeneratedCssClasses(source) {
  // Exported HTML has its own CSS embedded in a JS string; account for classes
  // declared there when checking classList hooks used by that generated page.
  const classes = [];
  for (const match of source.matchAll(/\.([a-zA-Z_][\w-]*)\.([a-zA-Z_][\w-]*)\s*\{/g)) {
    classes.push(match[1], match[2]);
  }
  return classes;
}

function collectJsSelectors(source) {
  const selectors = [];
  const pattern = /\b(?:querySelector|querySelectorAll|closest|matches)\s*\(\s*(["'\x60])([\s\S]*?)\1\s*\)/g;
  for (const match of source.matchAll(pattern)) {
    const value = match[2];
    if (!value.includes("\${") && !/["\x27]\s*\+|\+\s*["\x27]/.test(value)) selectors.push(value);
  }
  return selectors;
}

function collectJsClassHooks(source) {
  const hooks = [];
  for (const selector of collectJsSelectors(source)) {
    hooks.push(...collectMatches(selector, /\.([a-zA-Z_][\w-]*)/g));
  }
  hooks.push(...collectMatches(source, /\bclassList\.(?:add|remove|toggle|contains)\s*\(\s*["'\x60]([^"'\x60]+)["'\x60]/g));
  return hooks;
}

function collectJsIdHooks(source) {
  const hooks = [];
  for (const selector of collectJsSelectors(source)) {
    if (!selector.includes("\${")) hooks.push(...collectMatches(selector, /#([a-zA-Z_][\w-]*)/g));
  }
  hooks.push(...collectMatches(source, /\bgetElementById\s*\(\s*["'\x60]([^"'\x60]+)["'\x60]\s*\)/g));
  return hooks;
}

function collectDynamicIds(source) {
  const ids = [];
  ids.push(...collectMatches(source, /\bid\s*=\s*(["'\x60])([^"'\x60]*)\1/g, 2));
  ids.push(...collectMatches(source, /\.id\s*=\s*["'\x60]([^"'\x60]+)["'\x60]/g));
  return ids.filter(value => !value.includes("\${") && /^[\w:.-]+$/.test(value));
}

function auditDomContract(html, runtime = "", externalHtml = "", externalCss = "") {
  const markup = html.replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, "")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, "");
  const errors = [];
  const ids = collectMatches(markup, /\bid\s*=\s*(["'])([^"']+)\1/gi, 2);
  const duplicates = unique(ids.filter((id, index) => ids.indexOf(id) !== index));
  for (const id of duplicates) errors.push("Повторяющийся HTML id: #" + id);

  for (const tag of markup.matchAll(/<[a-z][^>]*>/gi)) {
    const count = [...tag[0].matchAll(/\bclass\s*=/gi)].length;
    if (count > 1) errors.push("Несколько class-атрибутов в HTML-теге: " + tag[0].slice(0, 100));
  }

  const cssSelectors = collectCssSelectors(html, externalCss);
  const cssIds = unique(cssSelectors.flatMap(selector => collectMatches(selector, /#([a-zA-Z_][\w-]*)/g)));
  for (const id of cssIds) errors.push("CSS использует id как стилистический селектор: #" + id);

  const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script\s*>/gi)].map(match => match[1]);
  if (runtime) scripts.push(runtime);
  const scriptSource = scripts.join("\n");
  const declaredClasses = new Set([
    ...collectClassTokens(markup),
    ...collectClassTokens(scriptSource),
    ...collectGeneratedCssClasses(scriptSource),
    ...cssSelectors.flatMap(selector => collectMatches(selector, /\.([a-zA-Z_][\w-]*)/g)),
  ]);
  const declaredIds = new Set([
    ...ids,
    ...collectMatches(externalHtml.replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, "").replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, ""), /\bid\s*=\s*(["\x27])([^"\x27]+)\1/gi, 2),
    ...collectDynamicIds(scriptSource),
  ]);

  const classHooks = unique(collectJsClassHooks(scriptSource));
  for (const name of classHooks) {
    if (!declaredClasses.has(name)) errors.push("JS обращается к неизвестному CSS/DOM-классу: ." + name);
  }

  const idHooks = unique(collectJsIdHooks(scriptSource));
  for (const id of idHooks) {
    if (!declaredIds.has(id)) errors.push("JS обращается к отсутствующему DOM id: #" + id);
  }

  return {
    errors: unique(errors),
    stats: {
      staticIds: ids.length,
      uniqueStaticIds: unique(ids).length,
      cssSelectors: cssSelectors.length,
      jsClassHooks: classHooks.length,
      jsIdHooks: idHooks.length,
    },
  };
}

async function main() {
  const html = await readFile(path.join(ROOT, ENTRY), "utf8");
  const app = await readFile(path.join(ROOT, RUNTIME), "utf8");
  const appearanceRuntime = await readFile(path.join(ROOT, APPEARANCE_RUNTIME), "utf8");
  const runtime = app + "\\n" + appearanceRuntime;
  const appearance = await readFile(path.join(ROOT, "appearance.html"), "utf8");
  const css = (await Promise.all(STYLESHEETS.map(file => readFile(path.join(ROOT, file), "utf8")))).join("\\n");
  const result = auditDomContract(html, runtime, appearance, css);
  console.log("Проверка DOM-контракта:", JSON.stringify(result.stats));
  if (result.errors.length) {
    console.error(result.errors.map((error, index) => (index + 1) + ". " + error).join("\n"));
    process.exitCode = 1;
  } else {
    console.log("DOM hooks, CSS-классы и HTML ID согласованы.");
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}

export { auditDomContract };
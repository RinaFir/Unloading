import { fromLegacyScheme, toLegacyScheme } from "../../../../core/model.mjs";
import {
  analyzeTextSync,
  applyTextSyncPlan,
  createTextSyncBaseline
} from "../../../../core/text-sync.mjs";

const clone = value => value == null ? value : JSON.parse(JSON.stringify(value));
const own = (value, key) => Object.prototype.hasOwnProperty.call(value, key);

function defaultStorage() {
  try { return globalThis.localStorage || null; } catch { return null; }
}

function storageKey(rootSchemaId, schemaId) {
  return "ploskost:text-sync:v1:" + encodeURIComponent(rootSchemaId) + ":" + encodeURIComponent(schemaId);
}

function isBaseline(value, schemaId, parentId) {
  return !!value &&
    value.version === 1 &&
    value.schemaId === schemaId &&
    (own(value, "parentId") ? value.parentId : null) === parentId &&
    Array.isArray(value.fragments) &&
    Array.isArray(value.relationships);
}

export function createStableTextIdFactory(source) {
  let hash = 2166136261;
  for (const character of String(source ?? "")) {
    hash = Math.imul(hash ^ character.charCodeAt(0), 16777619) >>> 0;
  }
  const token = hash.toString(36);
  let sequence = 0;
  return prefix => String(prefix || "node") + "_" + token + "_" + (++sequence).toString(36);
}

export function serializeBaselineText(model, baseline) {
  const schema = model.schemas.find(item => item.id === baseline.schemaId);
  if (!schema) throw new Error("Схема не найдена: " + baseline.schemaId);
  const encode = value => encodeURIComponent(String(value ?? ""));
  const lines = [
    "[[СХЕМА:" + encode(schema.name || "Схема") + "|id=" + schema.id + "]]",
    ""
  ];

  baseline.fragments.forEach(fragment => {
    lines.push("<!--ploskost:block id=" + fragment.id + "-->");
    lines.push(String(fragment.text ?? ""));
    lines.push("");
  });

  baseline.relationships.forEach(relation => {
    const direction = ["directed", "bidirectional", "undirected"].includes(relation.direction)
      ? relation.direction
      : "directed";
    const attrs = [
      "id=" + relation.id,
      "type=" + (direction === "bidirectional" ? "two" : "one"),
      "direction=" + direction,
      "relationType=" + encode(relation.type ?? "related"),
      "label=" + encode(relation.label ?? ""),
      "from=" + encode(relation.fromSide ?? "auto"),
      "to=" + encode(relation.toSide ?? "auto")
    ];
    lines.push("[[СВЯЗЬ:" + relation.fromId + "->" + relation.toId + "|" + attrs.join("|") + "]]");
  });

  return lines.join("\n").trim();
}

export function createTextSyncSession(rootScheme, currentScheme, options = {}) {
  const storage = own(options, "storage") ? options.storage : defaultStorage();
  const model = fromLegacyScheme(rootScheme);
  const schemaId = currentScheme?.id || model.schemas[0]?.id;
  const schema = model.schemas.find(item => item.id === schemaId);
  if (!schema) throw new Error("Активная схема не найдена: " + schemaId);

  const parentId = schema.parentNodeId || null;
  const key = storageKey(model.schemas[0].id, schemaId);
  let baseline = null;
  let restored = false;
  let storageAvailable = !!storage;

  if (storage) {
    try {
      const raw = storage.getItem(key);
      if (raw) {
        const candidate = JSON.parse(raw);
        if (isBaseline(candidate, schemaId, parentId)) {
          baseline = candidate;
          restored = true;
        }
      }
    } catch {
      storageAvailable = false;
    }
  }

  if (!baseline) baseline = createTextSyncBaseline(model, schemaId, { parentId });
  let persisted = restored;
  if (storage && !restored && storageAvailable) {
    try {
      storage.setItem(key, JSON.stringify(baseline));
      persisted = true;
    } catch {
      storageAvailable = false;
    }
  }

  return {
    rootSchemaId: model.schemas[0].id,
    schemaId,
    parentId,
    storageKey: key,
    baseline: clone(baseline),
    restored,
    persisted,
    storageAvailable
  };
}

export function persistTextSyncBaseline(session, baseline, storage = defaultStorage()) {
  session.baseline = clone(baseline);
  if (!storage) {
    session.persisted = false;
    session.storageAvailable = false;
    return false;
  }
  try {
    storage.setItem(session.storageKey, JSON.stringify(baseline));
    session.persisted = true;
    session.storageAvailable = true;
    return true;
  } catch {
    session.persisted = false;
    session.storageAvailable = false;
    return false;
  }
}

export function analyzeTextSyncSession(rootScheme, session, text, options = {}) {
  const model = fromLegacyScheme(rootScheme);
  const plan = analyzeTextSync({
    model,
    baseline: session.baseline,
    text,
    schemaId: session.schemaId,
    idFactory: options.idFactory || createStableTextIdFactory(text)
  });
  return { model, plan };
}

export function applyTextSyncSession(rootScheme, session, text, options = {}) {
  const { idFactory, ...applyOptions } = options;
  const { model, plan } = analyzeTextSyncSession(rootScheme, session, text, { idFactory });
  const result = applyTextSyncPlan(model, plan, applyOptions);
  const existingIds = new Set(model.nodes
    .filter(node => node.schemaId === session.schemaId && node.parentId === session.parentId && node.type !== "container")
    .map(node => node.id));
  const addedNodes = result.model.nodes.filter(node =>
    node.schemaId === session.schemaId &&
    node.parentId === session.parentId &&
    node.type !== "container" &&
    !existingIds.has(node.id)
  );

  if (addedNodes.length) {
    const viewState = result.model.views?.graph?.schemas?.[session.schemaId];
    if (viewState) {
      const current = toLegacyScheme(model, session.schemaId);
      const maxBottom = current.blocks.reduce((max, block) =>
        Math.max(max, (Number(block.y) || 0) + (Number(block.h) || 120)), 0);
      const startY = current.blocks.length ? maxBottom + 50 : 70;
      const style = {
        background: "#F5D26B",
        color: "#23262B",
        fontFamily: "Inter",
        fontSize: 18,
        fontWeight: 500,
        textAlign: "left",
        verticalAlign: "center",
        lineHeight: 1.4,
        borderColor: "#2C3036",
        borderWidth: 1,
        padding: 10
      };
      addedNodes.forEach((node, index) => {
        viewState.placements[node.id] = {
          x: 70 + (index % 3) * 340,
          y: startY + Math.floor(index / 3) * 190,
          width: 290,
          height: 126,
          color: "#F5D26B",
          style: clone(style)
        };
      });
    }
  }

  return {
    ...result,
    plan,
    rootScheme: toLegacyScheme(result.model, session.rootSchemaId)
  };
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function changeLabel(kind) {
  return ({
    add: "добавлено",
    update: "изменено",
    move: "перемещено",
    delete: "удалено",
    "add-relationship": "добавлена связь",
    "update-relationship": "изменена связь",
    "delete-relationship": "удалена связь"
  })[kind] || kind;
}

function requiresDeleteConfirmation(plan, choices) {
  const deletes = decision => {
    if (decision.conflict) return choices[decision.id] === "text" && !decision.text;
    return decision.textChanged && !decision.modelChanged && !decision.text;
  };
  return [...plan.fragmentDecisions, ...plan.relationDecisions].some(deletes);
}

function installUI() {
  if (typeof document === "undefined" || typeof window === "undefined") return;
  const button = document.getElementById("btnTextSync");
  const overlay = document.getElementById("textImportOverlay");
  const textArea = document.getElementById("importText");
  const nameInput = document.getElementById("importName");
  const status = document.getElementById("importStatus");
  const applyLegacyButton = document.getElementById("btnApplyText");
  const panel = document.getElementById("textSyncPanel");
  if (!button || !overlay || !textArea || !status || !panel || !applyLegacyButton) return;

  let session = null;

  function setStatus(message, error = false) {
    status.className = "text-import__status " + (error ? "text-import__status--error" : "text-import__status--good");
    status.textContent = message;
  }

  function editorBridge() {
    const bridge = window.ploskostEditor;
    if (!bridge || typeof bridge.getRootScheme !== "function" ||
        typeof bridge.getCurrentScheme !== "function" ||
        typeof bridge.replaceRootScheme !== "function") {
      throw new Error("Редактор не предоставил интерфейс синхронизации");
    }
    return bridge;
  }

  function appendChangeList(title, changes) {
    if (!changes.length) return;
    const section = element("section", "text-sync__change-section");
    section.appendChild(element("strong", "", title));
    const list = element("ul", "text-sync__change-list");
    changes.forEach(change => {
      const id = change.id === "__order__" ? "порядок заметок" : change.id;
      list.appendChild(element("li", "", id + " — " + changeLabel(change.kind)));
    });
    section.appendChild(list);
    panel.appendChild(section);
  }

  function readChoices() {
    const choices = {};
    panel.querySelectorAll("[data-sync-conflict]").forEach(select => {
      const id = select.dataset.syncConflict;
      if (!select.value) return;
      if (select.value === "merge") {
        const merge = [...panel.querySelectorAll("[data-sync-merge]")].find(item => item.dataset.syncMerge === id);
        choices[id] = { strategy: "merge", text: merge?.value ?? "" };
      } else {
        choices[id] = select.value;
      }
    });
    return choices;
  }

  function renderConflicts(conflicts) {
    conflicts.forEach(conflict => {
      const row = element("div", "text-sync__conflict");
      const isOrder = conflict.id === "__order__";
      const isRelation = String(conflict.kind).startsWith("relationship-");
      const label = isOrder
        ? "Порядок заметок изменён с обеих сторон"
        : (isRelation ? "Связь " + conflict.id : "Заметка " + conflict.id) + " · " + conflict.kind;
      row.appendChild(element("div", "text-sync__conflict-title", label));

      const select = element("select", "text-sync__conflict-choice");
      select.dataset.syncConflict = conflict.id;
      const choices = [
        ["", "Выбери решение"],
        ["text", "Применить текст"],
        ["model", "Оставить модель"]
      ];
      if (!isOrder && !isRelation) choices.push(["merge", "Объединить вручную"]);
      choices.forEach(([value, title]) => {
        const option = element("option", "", title);
        option.value = value;
        select.appendChild(option);
      });
      row.appendChild(select);

      if (!isOrder && !isRelation) {
        const merge = element("textarea", "text-sync__merge-text");
        merge.dataset.syncMerge = conflict.id;
        merge.placeholder = "Итоговый объединённый текст";
        merge.hidden = true;
        select.addEventListener("change", () => { merge.hidden = select.value !== "merge"; });
        row.appendChild(merge);
      }
      panel.appendChild(row);
    });
  }

  function renderPlan() {
    panel.innerHTML = "";
    if (!session) return;
    try {
      const { plan } = analyzeTextSyncSession(editorBridge().getRootScheme(), session, textArea.value);
      if (plan.errors.length) {
        plan.errors.forEach(message => panel.appendChild(element("div", "text-sync__error", message)));
        setStatus("Текст не прошёл проверку. Модель не изменена.", true);
        return;
      }

      panel.appendChild(element("div", "text-sync__summary",
        "Изменения в тексте: " + plan.textChanges.length +
        " · изменения в модели: " + plan.modelChanges.length +
        " · конфликтов: " + plan.conflicts.length));
      appendChangeList("Текст → модель", plan.textChanges);
      appendChangeList("Модель → текст", plan.modelChanges);
      if (plan.conflicts.length) {
        panel.appendChild(element("strong", "text-sync__section-title", "Нужно выбрать, какую версию сохранить"));
        renderConflicts(plan.conflicts);
      } else if (!plan.textChanges.length && !plan.modelChanges.length) {
        panel.appendChild(element("div", "text-sync__no-changes", "Текст и модель согласованы."));
      }

      const possibleDeletes = [...plan.fragmentDecisions, ...plan.relationDecisions]
        .some(decision => !decision.text);
      if (possibleDeletes) {
        const label = element("label", "text-sync__delete-confirm");
        const checkbox = element("input");
        checkbox.type = "checkbox";
        checkbox.id = "textSyncConfirmDeletes";
        label.appendChild(checkbox);
        label.appendChild(element("span", "", "Подтверждаю удаление заметок и/или связей, выбранное в тексте"));
        panel.appendChild(label);
      }

      const apply = element("button", "text-sync__apply", "Применить синхронизацию");
      apply.type = "button";
      apply.addEventListener("click", applySync);
      panel.appendChild(apply);
    } catch (error) {
      panel.appendChild(element("div", "text-sync__error", error.message || String(error)));
      setStatus("Не удалось разобрать текущую модель.", true);
    }
  }

  function applySync() {
    if (!session) return;
    try {
      const bridge = editorBridge();
      const root = bridge.getRootScheme();
      const choices = readChoices();
      const { plan } = analyzeTextSyncSession(root, session, textArea.value);
      if (plan.errors.length) {
        setStatus(plan.errors.join(" "), true);
        return;
      }
      const confirmDeletes = !!panel.querySelector("#textSyncConfirmDeletes")?.checked;
      if (requiresDeleteConfirmation(plan, choices) && !confirmDeletes) {
        setStatus("Удаление требует отдельного подтверждения. Отметь флажок ниже списка изменений.", true);
        return;
      }

      const result = applyTextSyncSession(root, session, textArea.value, {
        choices,
        confirmDeletes
      });
      bridge.replaceRootScheme(result.rootScheme);
      session.baseline = clone(result.baseline);
      textArea.value = result.text;
      const saved = persistTextSyncBaseline(session, result.baseline);
      renderPlan();
      setStatus(saved
        ? "Синхронизация применена. Текст, модель и согласованная версия обновлены."
        : "Синхронизация применена, но браузер не сохранил базовую версию. До перезагрузки она остаётся в памяти.",
      !saved);
    } catch (error) {
      setStatus(error.message || String(error), true);
    }
  }

  button.addEventListener("click", () => {
    session = null;
    applyLegacyButton.style.display = "none";
    nameInput.style.display = "none";
    try {
      const bridge = editorBridge();
      const root = bridge.getRootScheme();
      const current = bridge.getCurrentScheme();
      session = createTextSyncSession(root, current);
      const model = fromLegacyScheme(root);
      textArea.value = serializeBaselineText(model, session.baseline);
      nameInput.style.display = "none";
      document.getElementById("importDialogTitle").textContent = "ДВУСТОРОННЯЯ СИНХРОНИЗАЦИЯ";
      document.querySelector("#textImportDialog .text-import__subtitle").textContent =
        "Синхронизируется активный уровень: заметки и связи. Контейнеры и вложенные уровни остаются в редакторе структуры.";
      document.querySelector(".text-import__help").textContent =
        "Не удаляй HTML-комментарии-якоря: они сохраняют ID заметок. Для новой заметки добавь отдельный абзац; конфликтующие изменения требуют явного выбора. Удаление требует отдельного подтверждения.";
      document.getElementById("btnInsertOpenTag").style.display = "none";
      document.getElementById("btnInsertCloseTag").style.display = "none";
      document.getElementById("btnInsertExample").style.display = "none";
      applyLegacyButton.style.display = "none";
      document.getElementById("textDiffPanel").classList.remove("text-import__diff--visible");
      document.getElementById("textDiffPanel").innerHTML = "";
      panel.innerHTML = "";
      overlay.classList.remove("text-import--hidden");
      renderPlan();
      if (!session.storageAvailable) {
        setStatus("Локальное хранилище недоступно: базовая версия действует только до закрытия редактора.");
      } else if (session.restored) {
        setStatus("Загружена последняя согласованная версия. Изменения модели будут показаны отдельно.");
      } else {
        setStatus("Создана первая согласованная версия для этого уровня.");
      }
      textArea.focus();
    } catch (error) {
      setStatus(error.message || String(error), true);
      overlay.classList.remove("text-import--hidden");
    }
  });

  textArea.addEventListener("input", () => {
    if (session && !overlay.classList.contains("text-import--hidden")) renderPlan();
  });

  window.addEventListener("ploskost:text-import-closed", () => {
    session = null;
    panel.innerHTML = "";
    applyLegacyButton.style.display = "";
  });
}

installUI();

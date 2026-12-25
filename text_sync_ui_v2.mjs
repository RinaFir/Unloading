import {
  createTextSyncSession, serializeBaselineText, analyzeTextSyncSession,
  applyTextSyncSession, persistTextSyncBaseline
} from "./src/scripts/features/text-sync/text-sync-ui-v1.mjs";
import { fromLegacyScheme } from "./core/model.mjs";

const $ = id => document.getElementById(id);
const el = (tag, text) => { const node=document.createElement(tag); if(text!=null) node.textContent=text; return node; };

function mount() {
  const trigger=$("textSyncOpen");
  if(!trigger || !window.ploskostEditor) return;
  const overlay=el("div"); overlay.id="textSyncOverlay"; overlay.className="sync-overlay"; overlay.hidden=true;
  const dialog=el("section"); dialog.className="sync-dialog";
  const head=el("header"); head.className="sync-head";
  const title=el("div","ТЕКСТ ↔ МОДЕЛЬ"); title.className="sync-title";
  const close=el("button","Закрыть"); close.type="button"; close.addEventListener("click",()=>{overlay.hidden=true;});
  head.append(title,close);
  const help=el("p","Редактируй текст или схему. Изменения сравниваются с последней согласованной версией. ID-якоря в комментариях сохраняют соответствие узлов."); help.className="sync-help";
  const status=el("div","Подготовка синхронизации"); status.className="sync-status"; status.id="textSyncStatus";
  const textarea=el("textarea"); textarea.id="textSyncEditor"; textarea.spellcheck=false;
  const report=el("div"); report.id="textSyncReport"; report.className="sync-report";
  const actions=el("footer"); actions.className="sync-actions";
  const refresh=el("button","Пересчитать"); refresh.type="button";
  const applyButton=el("button","Применить изменения"); applyButton.type="button"; applyButton.className="primary";
  actions.append(refresh,applyButton);
  dialog.append(head,help,status,textarea,report,actions); overlay.append(dialog); document.body.append(overlay);

  let session=null;
  const setStatus=(message,error=false)=>{status.textContent=message;status.dataset.error=String(error);};
  const choices=()=>{
    const out={};
    report.querySelectorAll("[data-conflict]").forEach(select=>{if(select.value)out[select.dataset.conflict]=select.value;});
    return out;
  };
  function renderPlan(){
    report.replaceChildren();
    if(!session)return;
    try{
      const {plan}=analyzeTextSyncSession(window.ploskostEditor.getRootScheme(),session,textarea.value);
      if(plan.errors.length){plan.errors.forEach(message=>report.append(el("p",message)));setStatus("Ошибка разбора. Модель не изменена.",true);return;}
      report.append(el("strong","Текст → модель: "+plan.textChanges.length+" · Модель → текст: "+plan.modelChanges.length+" · Конфликты: "+plan.conflicts.length));
      for(const [heading,items] of [["Изменения из текста",plan.textChanges],["Изменения из модели",plan.modelChanges]]){
        if(!items.length)continue;
        report.append(el("h4",heading));
        const list=el("ul");
        items.forEach(item=>list.append(el("li",item.id+" — "+item.kind)));
        report.append(list);
      }
      if(plan.conflicts.length){
        report.append(el("h4","Разрешение конфликтов"));
        for(const conflict of plan.conflicts){
          const row=el("label");row.className="sync-conflict-row";
          row.append(el("span",conflict.id+" · "+conflict.kind));
          const select=el("select");select.dataset.conflict=conflict.id;
          for(const [value,label] of [["","Выбрать"],["text","Применить текст"],["model","Оставить модель"]]){
            const option=el("option",label);option.value=value;select.append(option);
          }
          row.append(select);report.append(row);
        }
      }
      {
        const label=el("label");label.className="sync-delete";
        const checkbox=el("input");checkbox.type="checkbox";checkbox.id="textSyncDeleteConfirm";
        label.append(checkbox,el("span","Подтверждаю удаление узлов и/или связей, указанных в тексте"));
        report.append(label);
      }
      setStatus(plan.conflicts.length?"Для применения разреши все конфликты.":"Сравнение готово.");
    }catch(error){report.append(el("p",error.message));setStatus("Не удалось сравнить версии.",true);}
  }
  function open(){
    try{
      const bridge=window.ploskostEditor;
      session=createTextSyncSession(bridge.getRootScheme(),bridge.getCurrentScheme());
      const canonical=fromLegacyScheme(bridge.getRootScheme());
      textarea.value=serializeBaselineText(canonical,session.baseline);
      renderPlan();
      setStatus(session.restored?"Восстановлена последняя согласованная версия.":"Создана начальная согласованная версия.");
      overlay.hidden=false;
    }catch(error){setStatus(error.message,true);overlay.hidden=false;}
  }
  function apply(){
    if(!session)return;
    try{
      const bridge=window.ploskostEditor;
      const selected=choices();
      const {plan}=analyzeTextSyncSession(bridge.getRootScheme(),session,textarea.value);
      if(plan.errors.length)throw new Error(plan.errors.join("; "));
      if(plan.conflicts.some(item=>!selected[item.id]))throw new Error("Разреши все конфликты перед применением.");
      const selectedDeletes=[...plan.fragmentDecisions,...plan.relationDecisions].some(item=>{
        if(item.conflict) return selected[item.id]==="text" && !item.text;
        return item.textChanged && !item.modelChanged && !item.text;
      });
      const confirmDeletes=!!$("textSyncDeleteConfirm")?.checked;
      if(selectedDeletes&&!confirmDeletes)throw new Error("Удаление требует отдельного подтверждения.");
      const result=applyTextSyncSession(bridge.getRootScheme(),session,textarea.value,{choices:selected,confirmDeletes});
      bridge.replaceRootScheme(result.rootScheme);
      session.baseline=result.baseline;
      textarea.value=result.text;
      const saved=persistTextSyncBaseline(session,result.baseline);
      renderPlan();
      setStatus(saved?"Синхронизация применена и базовая версия сохранена.":"Изменения применены, но хранилище недоступно.",!saved);
    }catch(error){setStatus(error.message,true);}
  }
  trigger.addEventListener("click",open);
  close.addEventListener("click",()=>{overlay.hidden=true;});
  refresh.addEventListener("click",renderPlan);
  applyButton.addEventListener("click",apply);
  textarea.addEventListener("input",renderPlan);
  overlay.addEventListener("click",event=>{if(event.target===overlay)overlay.hidden=true;});
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",mount,{once:true});else mount();

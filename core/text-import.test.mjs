import test from "node:test";
import assert from "node:assert/strict";
import {parseTextDocument} from "./text-import.mjs";

test("parses headings, paragraphs and nested list items into a parented block tree",()=>{
  const parsed=parseTextDocument("# Main\nIntroductory paragraph\n## Subsection\n- First item\n  - Nested item\n- Second item");
  assert.equal(parsed.blocks.length,6);
  assert.equal(parsed.blocks[0].text,"Main");
  assert.equal(parsed.blocks[0].type,"container");
  assert.equal(parsed.blocks[1].text,"Introductory paragraph");
  assert.equal(parsed.blocks[1].parentIndex,0);
  assert.equal(parsed.blocks[2].parentIndex,0);
  assert.equal(parsed.blocks[3].parentIndex,2);
  assert.equal(parsed.blocks[4].parentIndex,3);
  assert.equal(parsed.blocks[3].type,"container");
});

test("extracts explicit directed relations even when they follow text without a blank line",()=>{
  const parsed=parseTextDocument("Alpha\n\nBeta\nAlpha -> Beta: depends on");
  assert.deepEqual(parsed.links,[{fromIndex:0,toIndex:1,label:"depends on"}]);
  assert.equal(parsed.unresolved.length,0);
});

test("supports Unicode arrows and reports ambiguous or missing endpoints",()=>{
  const parsed=parseTextDocument("Alpha\n\nBeta\nAlpha → Beta: flow\nMissing -> Beta");
  assert.deepEqual(parsed.links,[{fromIndex:0,toIndex:1,label:"flow"}]);
  assert.equal(parsed.unresolved.length,1);
  assert.match(parsed.unresolved[0].reason,/не найден/);
});

test("rejects empty documents and leaves duplicate-title relations unresolved",()=>{
  assert.throws(()=>parseTextDocument("  "),/Добавьте текст/);
  const parsed=parseTextDocument("Same\n\nSame\n\nTarget\nSame -> Target");
  assert.equal(parsed.links.length,0);
  assert.match(parsed.unresolved[0].reason,/Неоднозначное/);
});

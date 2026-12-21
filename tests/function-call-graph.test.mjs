import test from "node:test";
import assert from "node:assert/strict";
import { analyzeSource } from "../tools/analyze-function-calls.mjs";

test("разрешает вызовы по лексической привязке, а не только по имени", () => {
  const source = `
    function target() {}
    function caller() { target(); }
    function outer() {
      function target() {}
      function inner() { target(); }
      inner();
    }
    const callback = () => target();
    function shadow() {
      const target = () => {};
      target();
    }
  `;
  const result = analyzeSource(source, "fixture.js");
  assert.equal(result.parseError, undefined);
  const targetCalls = result.edges.filter(edge => edge.targetName === "target");
  assert.equal(targetCalls.length, 4);
  assert.ok(targetCalls.some(edge => edge.caller.includes("caller")));
  assert.ok(targetCalls.some(edge => edge.caller.includes("inner")));
  assert.ok(targetCalls.some(edge => edge.caller.includes("callback")));
  const shadowCall = result.edges.find(edge => edge.caller.includes("shadow"));
  assert.ok(shadowCall);
  assert.notEqual(shadowCall.target, targetCalls[0].target);
});

test("различает функции с одинаковыми именами в разных областях", () => {
  const result = analyzeSource(`
    function run() {}
    function parent() {
      function run() {}
      run();
    }
    run();
  `, "scopes.js");
  const calls = result.edges.filter(edge => edge.targetName === "run");
  assert.equal(calls.length, 2);
  assert.equal(new Set(calls.map(edge => edge.target)).size, 2);
});

test("помечает вызовы методов как статически неразрешимые", () => {
  const result = analyzeSource("function draw(){ renderer.render(); }", "methods.js");
  assert.equal(result.unresolved.length, 1);
  assert.equal(result.unresolved[0].expression, "renderer.render");
});

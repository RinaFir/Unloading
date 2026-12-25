import test from "node:test";
import assert from "node:assert/strict";
import { serializeSchemeText } from "./scheme-text.mjs";

test("scheme serializer preserves IDs, nested containers, and relation metadata", () => {
  const scheme = {
    id: "root",
    name: "Root",
    blocks: [
      { id: "note-1", text: "First note" },
      {
        id: "container-1",
        text: "Nested section",
        childSchema: {
          id: "child",
          name: "Nested section",
          blocks: [{ id: "note-2", text: "Child note" }],
          connections: []
        }
      }
    ],
    connections: [{
      id: "relation-1",
      fromId: "note-1",
      toId: "container-1",
      type: "two",
      fromSide: "right",
      toSide: "left"
    }]
  };
  const text = serializeSchemeText(scheme);
  assert.ok(text.includes("[[СХЕМА:Root|id=root]]"));
  assert.ok(text.includes("<!--ploskost:block id=note-1-->"));
  assert.ok(text.includes("[[БЛОК:Nested%20section|id=container-1|kind=container|childId=child|childName=Nested%20section]]"));
  assert.ok(text.includes("<!--ploskost:block id=note-2-->"));
  assert.ok(text.includes("[[СВЯЗЬ:note-1->container-1|id=relation-1|type=two|from=right|to=left]]"));
});

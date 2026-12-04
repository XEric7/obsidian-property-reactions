import test from "node:test";
import assert from "node:assert/strict";
import { actionValue, equal, matches, newRule, shouldReact, validRule, type Properties, type Rule } from "../src/rules.ts";

function completionRule(): Rule {
  return {
    ...newRule("complete"),
    name: "Complete task",
    enabled: true,
    trigger: { kind: "value", property: "status", value: "done", conditions: [] },
    scope: { folder: "Tasks", tag: "task" },
    guards: [{ property: "completed", operator: "empty", value: "" }],
    action: { property: "completed", mode: "date", value: "" },
  };
}

test("reacts to a new value once and applies both scope restrictions", () => {
  const rule = completionRule();
  const before = { status: "todo" };
  const after = { status: "done" };
  assert.equal(shouldReact(rule, before, after, "Tasks/Sub/T.md", ["#Task"]), true);
  assert.equal(shouldReact(rule, after, after, "Tasks/T.md", ["#task"]), false);
  assert.equal(shouldReact(rule, before, after, "TasksArchive/T.md", ["#task"]), false);
  assert.equal(shouldReact(rule, before, after, "Tasks/T.md", ["#task/sub"]), false);
  assert.equal(shouldReact({ ...rule, enabled: false }, before, after, "Tasks/T.md", ["#task"]), false);
});

test("existing completion values are preserved and guard changes cannot trigger a rule", () => {
  const rule = completionRule();
  const done = { status: "done", completed: "2026-12-01" };
  assert.equal(shouldReact(rule, { status: "todo" }, done, "Tasks/T.md", ["#task"]), false);
  assert.equal(shouldReact(rule, done, { status: "done" }, "Tasks/T.md", ["#task"]), false);
});

test("condition groups fire on the transition to all true", () => {
  const rule = completionRule();
  rule.trigger.kind = "conditions";
  rule.trigger.conditions = [
    { property: "status", operator: "equals", value: "done" },
    { property: "blocked", operator: "not-equals", value: "true" },
  ];
  const reacts = (before: Properties, after: Properties) =>
    shouldReact(rule, before, after, "Tasks/T.md", ["#task"]);
  assert.equal(reacts({ status: "done", blocked: true }, { Status: "done", blocked: false }), true);
  assert.equal(reacts({ status: "todo", blocked: true }, { status: "done", blocked: true }), false);
  assert.equal(reacts({ status: "done", blocked: false }, { status: "done", blocked: false, priority: 1 }), false);
  assert.equal(validRule(rule), true);
  rule.trigger.conditions.length = 0;
  assert.equal(validRule(rule), false);
});

test("empty, typed values and nested arrays compare as property values", () => {
  const empty = { property: "value", operator: "empty", value: "" } as const;
  for (const value of [undefined, null, "", "  ", []]) assert.equal(matches(empty, { value }), true);
  for (const value of [false, 0, [null]]) assert.equal(matches(empty, { value }), false);
  const equals = { property: "value", operator: "equals", value: "true" } as const;
  assert.equal(matches(equals, { value: true }), true);
  assert.equal(matches(equals, { value: "true" }), false);
  assert.equal(equal({ b: 1, a: ["x"] }, { a: ["x"], b: 1 }), true);
});

test("new rules start disabled and fixed values and local timestamps retain their types", () => {
  const rule = newRule("draft");
  assert.equal(rule.enabled, false);
  assert.equal(validRule(rule), false);
  const now = new Date(2026, 0, 2, 3, 4, 5);
  assert.equal(actionValue({ ...rule.action, mode: "date" }, now), "2026-01-02");
  assert.equal(actionValue({ ...rule.action, mode: "datetime" }, now), "2026-01-02T03:04:05");
  assert.deepEqual(actionValue({ ...rule.action, value: '["todo", "done"]' }, now), ["todo", "done"]);
});

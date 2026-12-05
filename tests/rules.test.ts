import test from "node:test";
import assert from "node:assert/strict";
import {
  actionValue, canApplyRule, matches, matchesGroup, newRule, restoreRule, shouldReact, validRule,
  type Condition, type Connector, type Group, type NoteContext, type Properties, type Rule,
} from "../src/rules.ts";

function condition(source: Condition["source"], operator: Condition["operator"], value = "", property = ""): Condition {
  return { kind: "condition", source, operator, value, property };
}

function property(name: string, value: string): Condition {
  return condition("property", "equals", value, name);
}

function group(first: Condition | Group, ...rest: [Connector, Condition | Group][]): Group {
  return { kind: "group", rows: [{ connector: "and", node: first }, ...rest.map(([connector, node]) => ({ connector, node }))] };
}

function note(properties: Properties = {}, tags: string[] = [], path = "Tasks/Weekly.md"): NoteContext {
  return { properties, tags, path };
}

function completionRule(when: Group): Rule {
  return {
    ...newRule("complete"), name: "Complete task", enabled: true, when,
    action: { property: "completed", mode: "date", value: "" },
  };
}

test("AND binds before OR, and nested groups override that order", () => {
  const a = property("status", "done");
  const b = condition("tag", "equals", "#urgent");
  const c = condition("folder", "within", "Tasks");
  const d = condition("extension", "equals", ".md");
  const mixed = group(a, ["or", b], ["and", c]);
  const nested = group(group(a, ["or", group(b, ["and", d])]), ["and", c]);
  assert.equal(matchesGroup(mixed, note({ status: "done" }, [], "Archive/Weekly.md")), true);
  assert.equal(matchesGroup(nested, note({ status: "done" }, [], "Archive/Weekly.md")), false);
  assert.equal(matchesGroup(nested, note({ status: "todo" }, ["#Urgent"], "Tasks/Weekly.md")), true);
  assert.equal(matchesGroup(nested, note({ status: "todo" }, ["#Urgent"], "TasksArchive/Weekly.md")), false);
});

test("only the false-to-true transition of a new rule triggers", () => {
  const rule = completionRule(group(property("status", "done"), ["or", condition("tag", "equals", "review")]));
  const incomplete = note({ status: "todo" });
  const done = note({ status: "done" });
  const tagged = note({ status: "todo" }, ["#review"]);
  assert.equal(shouldReact(rule, incomplete, done), true);
  assert.equal(shouldReact(rule, incomplete, tagged), true);
  assert.equal(shouldReact(rule, done, tagged), false);
  assert.equal(shouldReact(rule, tagged, incomplete), false);
  assert.equal(shouldReact({ ...rule, enabled: false }, incomplete, done), false);
});

test("eligibility is evaluated at the trigger and never starts a rule by itself", () => {
  const rule = completionRule(group(property("status", "done")));
  rule.onlyIf = group(
    group(condition("tag", "equals", "task"), ["or", condition("folder", "within", "Projects")]),
    ["and", condition("property", "empty", "", "completed")],
  );
  const waiting = note({ status: "in-progress" });
  const done = note({ status: "done" });
  const eligible = note({ status: "done" }, ["#task"]);
  assert.equal(shouldReact(rule, waiting, done), false);
  assert.equal(shouldReact(rule, done, eligible), false);
  assert.equal(shouldReact(rule, note({ status: "done", completed: "2026-01-01" }, ["#task"]), eligible), false);
  assert.equal(shouldReact(rule, waiting, eligible), true);
  assert.equal(shouldReact(rule, waiting, note({ status: "done" }, [], "Projects/T.md")), true);
  assert.equal(canApplyRule(rule, eligible), true);
  assert.equal(canApplyRule(rule, done), false);
  assert.equal(canApplyRule(rule, note({ status: "done", completed: "2026-01-01" }, ["#task"])), false);
  assert.equal(canApplyRule(rule, note({ status: "in-progress" }, ["#task"])), false);
});

test("all five sources have scoped, typed comparisons", () => {
  const current = note({ Priority: 3, clients: ["Acme", 2], title: "Project Alpha", completed: null }, ["#Projects/Work", "#task"], "Tasks/Sub/Weekly.md");
  for (const predicate of [
    condition("property", "greater-or-equal", "3", "priority"),
    condition("property", "contains", "2", "clients"),
    condition("property", "contains", "Alpha", "title"),
    condition("property", "empty", "", "completed"),
    condition("property", "not-empty", "", "title"),
    condition("tag", "equals", "projects/work"),
    condition("tag", "contains", "work"),
    condition("tag", "not-contains", "home"),
    condition("name", "ends-with", ".md"),
    condition("folder", "equals", "/Tasks/Sub/"),
    condition("folder", "within", "Tasks"),
    condition("extension", "equals", ".MD"),
  ]) assert.equal(matches(predicate, current), true, JSON.stringify(predicate));
  for (const predicate of [
    condition("property", "greater-than", "4", "priority"),
    condition("property", "greater-than", '"2"', "priority"),
    condition("property", "contains", '"2"', "clients"),
    condition("tag", "equals", "#work"),
    condition("tag", "not-contains", "task"),
    condition("folder", "equals", "Tasks"),
    condition("folder", "within", "Task"),
  ]) assert.equal(matches(predicate, current), false, JSON.stringify(predicate));
});

test("empty properties distinguish false and zero, and tag emptiness works", () => {
  const empty = condition("property", "empty", "", "value");
  for (const value of [undefined, null, "", "  ", []]) assert.equal(matches(empty, note({ value })), true);
  for (const value of [false, 0, [null]]) assert.equal(matches(empty, note({ value })), false);
  assert.equal(matches(condition("tag", "empty"), note()), true);
  assert.equal(matches(condition("folder", "equals", "/"), note({}, [], "Root.md")), true);
});

test("old AND rules keep their original transition and apply all constraints", () => {
  const rule = restoreRule({
    id: "legacy", name: "Legacy task", enabled: true,
    trigger: { kind: "value", property: "status", value: "done", conditions: [] },
    scope: { folder: "Tasks", tag: "task" },
    guards: [{ property: "completed", operator: "empty", value: "" }],
    action: { property: "completed", mode: "date", value: "" },
  });
  assert.ok(rule);
  assert.equal(rule.when.rows.length, 1);
  assert.equal(rule.onlyIf.rows.length, 3);
  const todo = note({ status: "todo" }, ["#task"], "Tasks/Sub/Weekly.md");
  const done = note({ status: "done" }, ["#task"], todo.path);
  assert.equal(shouldReact(rule, todo, done), true);
  assert.equal(shouldReact(rule, { ...done, tags: [] }, done), false);
  assert.equal(shouldReact(rule, { ...done, path: "Inbox/Weekly.md" }, done), false);
  assert.equal(shouldReact(rule, note({ status: "done", completed: "2026-01-01" }, done.tags), done), false);
  assert.equal(shouldReact(rule, todo, note({ status: "done", completed: "2026-01-01" }, done.tags)), false);
  assert.deepEqual(restoreRule(JSON.parse(JSON.stringify(rule))), rule);
});

test("migrates existing grouped triggers and rejects broken or empty expressions", () => {
  const rule = restoreRule({
    id: "legacy-group", name: "Legacy group", enabled: true,
    trigger: { kind: "conditions", property: "", value: "", conditions: [
      { property: "status", operator: "equals", value: "done" },
      { property: "priority", operator: "not-equals", value: "0" },
    ] },
    scope: { folder: "", tag: "" }, guards: [],
    action: { property: "completed", mode: "date", value: "" },
  });
  assert.ok(rule);
  assert.equal(rule.onlyIf.rows.length, 0);
  assert.equal(shouldReact(rule, note({ status: "done", priority: 0 }), note({ status: "done", priority: 1 })), true);
  assert.equal(restoreRule({ ...rule, when: group(property("status", "done"), ["and", { kind: "group", rows: [] }]) }), undefined);
  assert.equal(restoreRule({ ...rule, when: group(condition("extension", "contains", "md")) }), undefined);
  assert.equal(restoreRule({ ...rule, onlyIf: group({ kind: "group", rows: [] }) }), undefined);
  assert.equal(restoreRule({}), undefined);
});

test("keeps the whole expression from one-group drafts and separates older preserved triggers", () => {
  const status = property("status", "done");
  const tag = condition("tag", "equals", "task");
  const prior = {
    id: "preview", name: "Preview rule", enabled: true,
    action: { property: "completed", mode: "date", value: "" },
    when: group(status, ["and", tag]),
  };
  const plain = restoreRule(prior);
  const fromLegacy = restoreRule({ ...prior, legacyTrigger: group(status) });
  assert.ok(plain && fromLegacy);
  assert.deepEqual(plain.when, prior.when);
  assert.equal(plain.onlyIf.rows.length, 0);
  assert.deepEqual(fromLegacy.when, group(status));
  assert.deepEqual(fromLegacy.onlyIf, group(tag));
  assert.equal(shouldReact(plain, note({ status: "done" }), note({ status: "done" }, ["#task"])), true);
  assert.equal(shouldReact(fromLegacy, note({ status: "done" }), note({ status: "done" }, ["#task"])), false);
});

test("new rules start disabled and actions retain local time and typed values", () => {
  const rule = newRule("draft");
  assert.equal(rule.enabled, false);
  assert.equal(rule.when.rows.length, 1);
  assert.equal(rule.onlyIf.rows.length, 0);
  assert.equal(validRule(rule), false);
  const now = new Date(2026, 0, 2, 3, 4, 5);
  assert.equal(actionValue({ ...rule.action, mode: "date" }, now), "2026-01-02");
  assert.equal(actionValue({ ...rule.action, mode: "datetime" }, now), "2026-01-02T03:04:05");
  assert.deepEqual(actionValue({ ...rule.action, value: '["in-progress", "done"]' }, now), ["in-progress", "done"]);
});

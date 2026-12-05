import assert from "node:assert/strict";
import test from "node:test";
import { readValue } from "../src/rules.ts";
import { comparisonSuggestions, matchingSuggestions } from "../src/suggestion-values.ts";

test("typeahead puts prefixes first, ignores case, and limits the result list", () => {
  const choices = ["last status", "Staff", "status", "state"];
  assert.deepEqual(matchingSuggestions(choices, " st ", 3), ["Staff", "status", "state"]);
  assert.deepEqual(matchingSuggestions(choices, "status", 3), ["status", "last status"]);
  assert.deepEqual(matchingSuggestions(choices, "", 2), ["last status", "Staff"]);
  assert.deepEqual(matchingSuggestions(choices, "unknown", 4), []);
  assert.deepEqual(matchingSuggestions(["#task", "#team/task"], "task", 3, (tag) => tag.replace(/^#/, "")),
    ["#task", "#team/task"]);
});

test("selected values preserve their types when parsed by the rule engine", () => {
  for (const original of ["done", "false", "42", '"done"', " padded ", "a\nb", false, 42, -0, null, ["a", "false", 7, -0]]) {
    const suggestion = comparisonSuggestions(original, "equals");
    assert.equal(suggestion.length, 1);
    assert.deepEqual(readValue(suggestion[0]), original);
  }
});

test("comparison suggestions follow the operator's operand type", () => {
  assert.deepEqual(comparisonSuggestions(["Acme", false, "false", {}], "contains"), ["Acme", "false", '"false"']);
  assert.deepEqual(comparisonSuggestions("5", "greater-than"), []);
  assert.deepEqual(comparisonSuggestions(5, "greater-than"), ["5"]);
  assert.deepEqual(comparisonSuggestions(true, "starts-with"), []);
  assert.deepEqual(comparisonSuggestions("example", "empty"), []);
});

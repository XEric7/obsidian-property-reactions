import assert from "node:assert/strict";
import test from "node:test";
import { messagesFor } from "../src/i18n.ts";

test("uses Chinese for Obsidian's Chinese locales and English elsewhere", () => {
  for (const locale of ["zh", "zh-TW", "zh-CN"]) {
    assert.equal(messagesFor(locale).historyCommand, "查看修改记录");
  }
  for (const locale of ["en", "en-GB", "ja", ""]) {
    assert.equal(messagesFor(locale).historyCommand, "View change history");
  }
});

test("localizes summaries without translating user rule names or property values", () => {
  for (const locale of ["en", "zh"]) {
    const messages = messagesFor(locale);
    assert.match(messages.confirmDelete("例 Rule"), /例 Rule/);
    assert.match(messages.ruleSummary(`status ${messages.operators.equals} done`, "completed"), /status.*done.*completed/);
  }
});

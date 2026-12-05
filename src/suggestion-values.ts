import { readValue, type Operator } from "./rules.ts";

export function matchingSuggestions(
  choices: readonly string[], query: string, limit: number, normalize = (value: string) => value.toLowerCase(),
): string[] {
  const needle = normalize(query.trim());
  if (!needle) return choices.slice(0, limit);

  const prefixes: string[] = [];
  const substrings: string[] = [];
  for (const choice of choices) {
    const text = normalize(choice);
    if (text.startsWith(needle)) {
      prefixes.push(choice);
      if (prefixes.length === limit) break;
    } else if (substrings.length < limit && text.includes(needle)) substrings.push(choice);
  }
  return [...prefixes, ...substrings.slice(0, limit - prefixes.length)];
}

function inputValue(value: unknown): string | undefined {
  if (typeof value === "string" && value.trim() && value.length <= 200) {
    // Keep values like "false" and "42" strings when the rule parses its input.
    return /^\s|\s$|[\r\n]/.test(value) || readValue(value) !== value
      ? JSON.stringify(value) : value;
  }
  if (typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value))) {
    return Object.is(value, -0) ? "-0" : String(value);
  }
  if (value === null) return "null";
  return undefined;
}

export function comparisonSuggestions(value: unknown, operator: Operator): string[] {
  switch (operator) {
    case "empty":
    case "not-empty":
      return [];
    case "contains":
    case "not-contains":
      if (Array.isArray(value)) return value.flatMap((item: unknown) => inputValue(item) ?? []);
      if (typeof value !== "string") return [];
      break;
    case "starts-with":
    case "ends-with":
      if (typeof value !== "string") return [];
      break;
    case "greater-than":
    case "greater-or-equal":
    case "less-than":
    case "less-or-equal":
      if (typeof value !== "number") return [];
      break;
    case "equals":
    case "not-equals":
      if (Array.isArray(value)) {
        const items = Array.from(value, (item: unknown) => {
          const formatted = inputValue(item);
          return formatted !== undefined && typeof item === "string" ? JSON.stringify(item) : formatted;
        });
        if (items.includes(undefined)) return [];
        const encoded = `[${items.join(",")}]`;
        return encoded.length <= 200 ? [encoded] : [];
      }
      break;
  }
  const formatted = inputValue(value);
  return formatted === undefined ? [] : [formatted];
}

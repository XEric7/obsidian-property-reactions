export type Properties = Record<string, unknown>;
export type Operator = "equals" | "not-equals" | "empty";
export type ValueMode = "fixed" | "date" | "datetime";

export interface Condition {
  property: string;
  operator: Operator;
  value: string;
}

export interface Rule {
  id: string;
  name: string;
  enabled: boolean;
  trigger: { kind: "value" | "conditions"; property: string; value: string; conditions: Condition[] };
  scope: { folder: string; tag: string };
  guards: Condition[];
  action: { property: string; mode: ValueMode; value: string };
}

export function newRule(id: string): Rule {
  return {
    id,
    name: "",
    enabled: false,
    trigger: { kind: "value", property: "", value: "", conditions: [] },
    scope: { folder: "", tag: "" },
    guards: [],
    action: { property: "", mode: "fixed", value: "" },
  };
}

export function readValue(input: string): unknown {
  try {
    return JSON.parse(input) as unknown;
  } catch {
    return input;
  }
}

export function propertyKey(properties: Properties, name: string): string {
  if (Object.hasOwn(properties, name)) return name;
  return Object.keys(properties).find((key) => key.toLowerCase() === name.toLowerCase()) ?? name;
}

export function propertyValue(properties: Properties, name: string): unknown {
  const key = propertyKey(properties, name);
  return Object.hasOwn(properties, key) ? properties[key] : undefined;
}

export function equal(left: unknown, right: unknown, seen = new WeakMap<object, WeakSet<object>>()): boolean {
  if (Object.is(left, right)) return true;
  if (left === null || right === null || typeof left !== "object" || typeof right !== "object") {
    return false;
  }
  if (left instanceof Date || right instanceof Date) {
    return left instanceof Date && right instanceof Date && left.getTime() === right.getTime();
  }
  const previous = seen.get(left) ?? new WeakSet<object>();
  if (previous.has(right)) return true;
  previous.add(right);
  seen.set(left, previous);
  if (Array.isArray(left) || Array.isArray(right)) {
    return Array.isArray(left) && Array.isArray(right)
      && left.length === right.length && left.every((value, index) => equal(value, right[index], seen));
  }
  const leftKeys = Object.keys(left);
  return leftKeys.length === Object.keys(right).length && leftKeys.every((key) =>
    Object.hasOwn(right, key) && equal((left as Properties)[key], (right as Properties)[key], seen),
  );
}

export function matches(condition: Condition, properties: Properties): boolean {
  const actual = propertyValue(properties, condition.property);
  if (condition.operator === "empty") {
    return actual == null
      || (typeof actual === "string" && actual.trim() === "")
      || (Array.isArray(actual) && actual.length === 0);
  }
  const matchesValue = equal(actual, readValue(condition.value));
  return condition.operator === "equals" ? matchesValue : !matchesValue;
}

export function triggerMatches(rule: Rule, properties: Properties): boolean {
  const { trigger } = rule;
  if (trigger.kind === "value") {
    return matches({ property: trigger.property, operator: "equals", value: trigger.value }, properties);
  }
  return trigger.conditions.every((condition) => matches(condition, properties));
}

export function matchesScope(scope: Rule["scope"], path: string, tags: string[]): boolean {
  if (scope.folder && !path.startsWith(scope.folder + "/")) return false;
  if (!scope.tag) return true;
  const tag = scope.tag.toLowerCase();
  return tags.some((candidate) => candidate.toLowerCase().replace(/^#/, "") === tag);
}

export function shouldReact(
  rule: Rule, previous: Properties, current: Properties, path: string, tags: string[],
): boolean {
  return rule.enabled
    && matchesScope(rule.scope, path, tags)
    && !triggerMatches(rule, previous)
    && triggerMatches(rule, current)
    && rule.guards.every((condition) => matches(condition, current));
}

export function localTimestamp(date: Date): string {
  const pad = (number: number) => String(number).padStart(2, "0");
  const day = [String(date.getFullYear()).padStart(4, "0"), pad(date.getMonth() + 1), pad(date.getDate())].join("-");
  return day + "T" + [date.getHours(), date.getMinutes(), date.getSeconds()].map(pad).join(":");
}

export function actionValue(action: Rule["action"], date: Date): unknown {
  if (action.mode === "fixed") return readValue(action.value);
  const timestamp = localTimestamp(date);
  return action.mode === "date" ? timestamp.slice(0, 10) : timestamp;
}

export function validRule(rule: Rule): boolean {
  const validCondition = (condition: Condition) => condition && typeof condition.property === "string"
    && Boolean(condition.property.trim())
    && ["equals", "not-equals", "empty"].includes(condition.operator)
    && typeof condition.value === "string";
  return typeof rule.id === "string" && typeof rule.name === "string" && Boolean(rule.name.trim())
    && typeof rule.enabled === "boolean"
    && typeof rule.scope?.folder === "string" && typeof rule.scope.tag === "string"
    && typeof rule.action?.property === "string" && Boolean(rule.action.property.trim())
    && ["fixed", "date", "datetime"].includes(rule.action.mode) && typeof rule.action.value === "string"
    && Array.isArray(rule.guards) && rule.guards.every(validCondition)
    && Array.isArray(rule.trigger?.conditions) && typeof rule.trigger.property === "string"
    && typeof rule.trigger.value === "string"
    && (rule.trigger.kind === "value"
      ? Boolean(rule.trigger.property.trim())
      : rule.trigger.kind === "conditions" && rule.trigger.conditions.length > 0
        && rule.trigger.conditions.every(validCondition));
}

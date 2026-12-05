export type Properties = Record<string, unknown>;
export type ValueMode = "fixed" | "date" | "datetime";
export type Connector = "and" | "or";

const textOperators = ["equals", "not-equals", "contains", "not-contains", "starts-with", "ends-with"] as const;
const emptyOperators = ["empty", "not-empty"] as const;
export const operatorsBySource = {
  property: [
    ...textOperators, ...emptyOperators, "greater-than", "greater-or-equal", "less-than", "less-or-equal",
  ],
  tag: [...textOperators, ...emptyOperators],
  name: textOperators,
  folder: [...textOperators, "within", ...emptyOperators],
  extension: ["equals", "not-equals"],
} as const;

export type Source = keyof typeof operatorsBySource;
export type Operator = (typeof operatorsBySource)[Source][number];

export interface Condition {
  kind: "condition";
  source: Source;
  property: string;
  operator: Operator;
  value: string;
}

export interface Group {
  kind: "group";
  rows: { connector: Connector; node: Condition | Group }[];
}

export interface Rule {
  id: string;
  name: string;
  enabled: boolean;
  when: Group;
  onlyIf: Group;
  action: { property: string; mode: ValueMode; value: string };
}

export interface NoteContext {
  properties: Properties;
  tags: string[];
  path: string;
}

export function newCondition(): Condition {
  return { kind: "condition", source: "property", property: "", operator: "equals", value: "" };
}

export function newGroup(): Group {
  return { kind: "group", rows: [{ connector: "and", node: newCondition() }] };
}

export function newRule(id: string): Rule {
  return {
    id,
    name: "",
    enabled: false,
    when: newGroup(),
    onlyIf: { kind: "group", rows: [] },
    action: { property: "", mode: "fixed", value: "" },
  };
}

export function operatorsFor(source: Source): readonly Operator[] {
  return operatorsBySource[source];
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

function isEmpty(value: unknown): boolean {
  return value == null || (typeof value === "string" && value.trim() === "")
    || (Array.isArray(value) && value.length === 0);
}

function folderPath(value: string): string {
  return value.replace(/\\/g, "/").split("/").filter((part) => part && part !== ".").join("/");
}

function normalizedTag(value: string): string {
  return value.trim().replace(/^#/, "").toLowerCase();
}

function compare(value: unknown, operator: Operator, expected: unknown): boolean {
  switch (operator) {
    case "empty": return isEmpty(value);
    case "not-empty": return !isEmpty(value);
    case "equals": return equal(value, expected);
    case "not-equals": return !equal(value, expected);
    case "contains":
    case "not-contains": {
      const contains = Array.isArray(value)
        ? value.some((item) => equal(item, expected))
        : typeof value === "string" && typeof expected === "string" && value.includes(expected);
      return operator === "contains" ? contains : !contains;
    }
    case "starts-with": return typeof value === "string" && typeof expected === "string" && value.startsWith(expected);
    case "ends-with": return typeof value === "string" && typeof expected === "string" && value.endsWith(expected);
    case "within": return typeof value === "string" && typeof expected === "string"
      && (expected === "" || value === expected || value.startsWith(expected + "/"));
  }
  if (typeof value !== "number" || typeof expected !== "number") return false;
  switch (operator) {
    case "greater-than": return value > expected;
    case "greater-or-equal": return value >= expected;
    case "less-than": return value < expected;
    case "less-or-equal": return value <= expected;
  }
}

export function matches(condition: Condition, note: NoteContext): boolean {
  const { operator, source, value } = condition;
  if (source === "property") return compare(propertyValue(note.properties, condition.property), operator, readValue(value));
  if (source === "tag") {
    if (operator === "empty" || operator === "not-empty") return compare(note.tags, operator, undefined);
    const expected = normalizedTag(value);
    const positive = operator === "not-equals" ? "equals" : operator === "not-contains" ? "contains" : operator;
    const any = note.tags.some((tag) => compare(normalizedTag(tag), positive, expected));
    return operator === positive ? any : !any;
  }
  const lastSlash = note.path.lastIndexOf("/");
  if (source === "folder") return compare(note.path.slice(0, Math.max(0, lastSlash)), operator, folderPath(value));
  const name = note.path.slice(lastSlash + 1);
  if (source === "name") return compare(name, operator, value);
  const lastDot = name.lastIndexOf(".");
  const extension = lastDot < 0 ? "" : name.slice(lastDot + 1).toLowerCase();
  return compare(extension, operator, value.trim().replace(/^\./, "").toLowerCase());
}

export function matchesGroup(group: Group, note: NoteContext): boolean {
  if (group.rows.length === 0) return false;
  // Within a group, OR separates runs of ANDs. A nested group is a single operand.
  let conjunction = true;
  for (const [index, { connector, node }] of group.rows.entries()) {
    if (index > 0 && connector === "or") {
      if (conjunction) return true;
      conjunction = true;
    }
    conjunction &&= node.kind === "group" ? matchesGroup(node, note) : matches(node, note);
  }
  return conjunction;
}

export function canApplyRule(rule: Rule, note: NoteContext): boolean {
  return rule.enabled
    && matchesGroup(rule.when, note)
    && (rule.onlyIf.rows.length === 0 || matchesGroup(rule.onlyIf, note));
}

export function shouldReact(rule: Rule, previous: NoteContext, current: NoteContext): boolean {
  return canApplyRule(rule, current) && !matchesGroup(rule.when, previous);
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

export function requiresValue(operator: Operator): boolean {
  return operator !== "empty" && operator !== "not-empty";
}

function validGroup(group: unknown, allowEmpty = false): group is Group {
  if (!group || typeof group !== "object") return false;
  const candidate = group as Partial<Group>;
  return candidate.kind === "group" && Array.isArray(candidate.rows) && (allowEmpty || candidate.rows.length > 0)
    && candidate.rows.every((row) => row && (row.connector === "and" || row.connector === "or")
      && (row.node?.kind === "group" ? validGroup(row.node) : validCondition(row.node)));
}

function validCondition(value: unknown): value is Condition {
  if (!value || typeof value !== "object") return false;
  const condition = value as Partial<Condition>;
  const { source, operator, property } = condition;
  return condition.kind === "condition" && typeof source === "string" && Object.hasOwn(operatorsBySource, source)
    && typeof operator === "string" && operatorsFor(source).includes(operator)
    && typeof property === "string" && (source !== "property" || Boolean(property.trim()))
    && typeof condition.value === "string"
    && (!requiresValue(operator) || source === "property" || Boolean(condition.value.trim()));
}

function validRuleFields(rule: Partial<Rule>): boolean {
  return typeof rule.id === "string" && typeof rule.name === "string" && Boolean(rule.name.trim())
    && typeof rule.enabled === "boolean"
    && typeof rule.action?.property === "string" && Boolean(rule.action.property.trim())
    && ["fixed", "date", "datetime"].includes(rule.action.mode) && typeof rule.action.value === "string";
}

export function validRule(rule: Rule): boolean {
  return validRuleFields(rule) && validGroup(rule.when) && validGroup(rule.onlyIf, true);
}

type LegacyCondition = Pick<Condition, "property" | "value"> & { operator: "equals" | "not-equals" | "empty" };

type RuleFields = Pick<Rule, "id" | "name" | "enabled" | "action">;

interface LegacyRule extends RuleFields {
  trigger: { kind: "value" | "conditions"; property: string; value: string; conditions: LegacyCondition[] };
  scope: { folder: string; tag: string };
  guards: LegacyCondition[];
}

function legacyCondition(item: LegacyCondition): Condition {
  return { kind: "condition", source: "property", property: item.property, operator: item.operator, value: item.value };
}

function allOf(conditions: Condition[]): Group {
  return { kind: "group", rows: conditions.map((node) => ({ connector: "and", node })) };
}

export function restoreRule(value: unknown): Rule | undefined {
  if (!value || typeof value !== "object") return undefined;
  if ("onlyIf" in value) {
    const rule = value as Rule;
    return validRule(rule) ? rule : undefined;
  }
  if ("when" in value) {
    const { id, name, enabled, action, when, legacyTrigger } = value as RuleFields & {
      when: unknown; legacyTrigger?: unknown;
    };
    if (!validRuleFields({ id, name, enabled, action }) || !validGroup(when)) return undefined;
    if (legacyTrigger === undefined) return { id, name, enabled, action, when, onlyIf: allOf([]) };
    if (!validGroup(legacyTrigger)) return undefined;

    // Earlier development builds appended the old filters to the trigger as AND rows.
    const count = legacyTrigger.rows.length;
    const filters = when.rows.slice(count);
    const canSplit = equal(when.rows.slice(0, count), legacyTrigger.rows)
      && filters.every(({ connector }) => connector === "and");
    const onlyIf: Group = canSplit ? { kind: "group", rows: filters } : when;
    return { id, name, enabled, action, when: legacyTrigger, onlyIf };
  }
  const { id, name, enabled, action, trigger, scope, guards } = value as LegacyRule;
  if (!validRuleFields({ id, name, enabled, action }) || typeof scope?.folder !== "string"
      || typeof scope.tag !== "string" || !Array.isArray(guards)
      || !guards.every((item) => item && validCondition(legacyCondition(item)))) return undefined;

  let triggers: Condition[];
  if (trigger?.kind === "value") {
    triggers = [legacyCondition({ property: trigger.property, operator: "equals", value: trigger.value })];
  } else if (trigger?.kind === "conditions" && Array.isArray(trigger.conditions) && trigger.conditions.every(Boolean)) {
    triggers = trigger.conditions.map(legacyCondition);
  } else {
    return undefined;
  }
  const extra = guards.map(legacyCondition);
  if (scope.folder) extra.push({ kind: "condition", source: "folder", property: "", operator: "within", value: scope.folder });
  if (scope.tag) extra.push({ kind: "condition", source: "tag", property: "", operator: "equals", value: scope.tag });
  const rule: Rule = { id, name, enabled, action, when: allOf(triggers), onlyIf: allOf(extra) };
  return validRule(rule) ? rule : undefined;
}

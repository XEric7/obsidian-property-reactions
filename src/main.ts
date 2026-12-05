import {
  getFrontMatterInfo, getLanguage, normalizePath, Notice, parseFrontMatterTags, parseYaml,
  Plugin, stringifyYaml, TFile, TFolder, Vault,
  type CachedMetadata,
} from "obsidian";
import { messagesFor } from "./i18n";
import {
  actionValue, equal, matchesGroup, propertyKey, restoreRule, shouldReact,
  type NoteContext, type Properties, type Rule,
} from "./rules";
import { HistoryModal, ReactionsSettings } from "./settings";

export interface Change {
  path: string;
  rule: string;
  property: string;
  before: string | null;
  after: string;
  time: string;
  undoneAt?: string;
  missing?: boolean;
}

type PropertyChange = { key: string; before: unknown; after: unknown };
type Snapshot = { path: string; properties: Properties; inlineTags: string[] };

function inlineTags(cache: CachedMetadata): string[] {
  return cache.tags?.map(({ tag }) => tag) ?? [];
}

function context(snapshot: Snapshot): NoteContext {
  return {
    path: snapshot.path,
    properties: snapshot.properties,
    tags: [...(parseFrontMatterTags(snapshot.properties) ?? []), ...snapshot.inlineTags],
  };
}

const skipWrite = new Error("No property update");

function asProperties(value: unknown): Properties | undefined {
  if (value == null) return {};
  return typeof value === "object" && !Array.isArray(value) && !(value instanceof Date)
    ? value as Properties : undefined;
}

function validChange(value: unknown): value is Change {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<Change>;
  return typeof item.path === "string" && typeof item.property === "string"
    && typeof item.rule === "string" && typeof item.time === "string"
    && (item.before === null || typeof item.before === "string") && typeof item.after === "string";
}

export default class PropertyReactions extends Plugin {
  readonly messages = messagesFor(getLanguage());
  rules: Rule[] = [];
  history: Change[] = [];

  private active = false;
  private readonly observed = new WeakMap<TFile, Snapshot | undefined>();
  private readonly echoes = new WeakMap<TFile, Map<string, PropertyChange>>();
  private readonly queues = new WeakMap<TFile, Promise<unknown>>();
  private saving = Promise.resolve();

  async onload(): Promise<void> {
    const data = await this.loadData() as { rules?: unknown[]; history?: Change[] } | null;
    if (Array.isArray(data?.rules)) this.rules = data.rules.map(restoreRule).filter((rule) => rule !== undefined);
    if (Array.isArray(data?.history)) this.history = data.history.filter(validChange);
    this.addSettingTab(new ReactionsSettings(this.app, this));
    this.addCommand({
      id: "show-history",
      name: this.messages.historyCommand,
      callback: () => new HistoryModal(this.app, this).open(),
    });

    this.active = true;
    this.app.workspace.onLayoutReady(() => {
      if (this.active) this.listenForChanges();
    });
  }

  onunload(): void {
    this.active = false;
  }

  private listenForChanges(): void {
    this.registerEvent(this.app.vault.on("modify", (file) => {
      if (!(file instanceof TFile) || file.extension !== "md" || this.observed.has(file)) return;

      // Obsidian indexes a modified file asynchronously. Capture its existing cache
      // before reindexing, including notes that have only been edited through Bases.
      this.observed.set(file, this.cachedSnapshot(file, file.path));
    }));
    this.registerEvent(this.app.metadataCache.on("changed", (file, text, cache) => {
      if (file.extension !== "md" || !this.observed.has(file)) return;
      try {
        const info = getFrontMatterInfo(text);
        const current = asProperties(info.exists ? parseYaml(info.frontmatter) : null);
        if (!current) {
          this.observed.set(file, undefined);
          this.echoes.delete(file);
          return;
        }
        this.onNoteChanged(file, { path: file.path, properties: current, inlineTags: inlineTags(cache) });
      } catch {
        // Do not compare across a revision with invalid YAML.
        this.observed.set(file, undefined);
        this.echoes.delete(file);
      }
    }));
    this.registerEvent(this.app.vault.on("rename", (file, oldPath) => {
      this.updateHistoryPaths(oldPath, file.path);
      if (file instanceof TFile) this.onFileRenamed(file, oldPath);
      else if (file instanceof TFolder) {
        Vault.recurseChildren(file, (child) => {
          if (child instanceof TFile) this.onFileRenamed(child, oldPath + child.path.slice(file.path.length));
        });
      }
    }));
    this.registerEvent(this.app.vault.on("delete", (file) => {
      this.updateHistoryPaths(file.path);
    }));
  }

  private cachedSnapshot(file: TFile, path: string): Snapshot | undefined {
    const cache = this.app.metadataCache.getFileCache(file);
    return cache ? { path, properties: { ...cache.frontmatter }, inlineTags: inlineTags(cache) } : undefined;
  }

  private onFileRenamed(file: TFile, oldPath: string): void {
    if (file.extension !== "md") {
      this.observed.delete(file);
      this.echoes.delete(file);
      return;
    }
    const previous = this.observed.has(file) ? this.observed.get(file) : this.cachedSnapshot(file, oldPath);
    if (!previous || previous.path === file.path) return;
    this.onNoteChanged(file, { ...previous, path: file.path }, previous);
  }

  private onNoteChanged(file: TFile, current: Snapshot, previous = this.observed.get(file)): void {
    this.observed.set(file, current);
    // Advance the old side past our writes. A coalesced cache event can still
    // trigger rules for other properties changed by the user.
    const baseline = { ...previous?.properties };
    const echoes = this.echoes.get(file);
    if (echoes) {
      for (const [key, change] of echoes) {
        const value = Object.hasOwn(current.properties, key) ? current.properties[key] : undefined;
        if (equal(value, change.before) && !equal(value, change.after)) continue;
        if (change.after === undefined) delete baseline[key];
        else Object.defineProperty(baseline, key, { value: change.after, enumerable: true, configurable: true });
        echoes.delete(key);
      }
      if (echoes.size === 0) this.echoes.delete(file);
    }

    if (!previous || (previous.path === current.path && equal(previous.inlineTags, current.inlineTags)
      && equal(baseline, current.properties))) return;
    const before = context({ ...previous, properties: baseline });
    const after = context(current);
    const rules = this.rules.filter((rule) => shouldReact(rule, before, after));
    if (rules.length === 0) return;
    void this.enqueue(file, () => this.applyRules(file, current, rules)).catch((error: unknown) => {
      console.error("Property Reactions: write failed", error);
      new Notice(this.messages.writeFailed(file.path));
    });
  }

  private async applyRules(file: TFile, expected: Snapshot, candidates: Rule[]): Promise<void> {
    const entries: Change[] = [];
    await this.write(file, (current) => {
      const cache = this.app.metadataCache.getFileCache(file);
      const note = context({ path: file.path, properties: current, inlineTags: cache ? inlineTags(cache) : expected.inlineTags });
      const now = new Date();
      const updates = new Map<string, PropertyChange>();
      for (const rule of candidates) {
        if (!rule.enabled || !this.rules.includes(rule) || !matchesGroup(rule.when, note)) continue;
        const key = propertyKey(current, rule.action.property);
        const before = Object.hasOwn(current, key) ? current[key] : undefined;
        const original = Object.hasOwn(expected.properties, key) ? expected.properties[key] : undefined;
        if (!equal(before, original)) continue;
        const after = actionValue(rule.action, now);
        if (updates.has(key.toLowerCase()) || equal(before, after)) continue;
        entries.push({
          path: file.path, rule: rule.name, property: key, time: now.toISOString(),
          before: before === undefined ? null : stringifyYaml({ value: before }),
          after: stringifyYaml({ value: after }),
        });
        updates.set(key.toLowerCase(), { key, before, after });
      }
      return [...updates.values()];
    });
    if (entries.length === 0) return;
    for (const entry of entries) {
      entry.path = file.path;
      if (this.app.vault.getFileByPath(file.path) !== file) entry.missing = true;
    }
    this.history.push(...entries);
    await this.persist();
  }

  async undo(change: Change): Promise<void> {
    const file = change.missing ? null : this.app.vault.getFileByPath(change.path);
    if (!file || file.extension !== "md") throw new Error(this.messages.noteMissing);
    await this.enqueue(file, async () => {
      const restored = await this.write(file, (current) => {
        if (change.undoneAt || change.missing || change.path !== file.path) return [];
        const key = propertyKey(current, change.property);
        const before = Object.hasOwn(current, key) ? current[key] : undefined;
        const written = (parseYaml(change.after) as Properties).value;
        if (!this.canUndo(change) || key !== change.property || !equal(before, written)) return [];
        const after = change.before === null ? undefined : (parseYaml(change.before) as Properties).value;
        return [{ key, before, after }];
      }).catch((error: unknown) => {
        console.error("Property Reactions: undo failed", error);
        throw new Error(this.messages.undoFailed);
      });
      if (!restored) throw new Error(this.messages.undoConflict);
      change.undoneAt = new Date().toISOString();
      await this.persist();
    }, true);
  }

  canUndo(change: Change): boolean {
    return !change.undoneAt && !change.missing && !this.history.slice(this.history.indexOf(change) + 1)
      .some((later) => !later.undoneAt && !later.missing && later.path === change.path
        && later.property.toLowerCase() === change.property.toLowerCase());
  }

  private async write(
    file: TFile, plan: (current: Properties) => PropertyChange[],
  ): Promise<boolean> {
    let pending: Map<string, PropertyChange> | undefined;
    let prior: Map<string, PropertyChange> | undefined;
    try {
      await this.app.fileManager.processFrontMatter(file, (frontmatter: Properties) => {
        if (!this.active || file.extension !== "md" || this.app.vault.getFileByPath(file.path) !== file) throw skipWrite;
        const updates = plan(frontmatter);
        if (updates.length === 0) throw skipWrite;
        prior = this.echoes.get(file);
        pending = new Map(prior);
        for (const update of updates) {
          const existing = pending.get(update.key);
          pending.set(update.key, { ...update, before: existing ? existing.before : update.before });
          if (update.after === undefined) delete frontmatter[update.key];
          else Object.defineProperty(frontmatter, update.key, {
            value: update.after, enumerable: true, configurable: true, writable: true,
          });
        }
        this.echoes.set(file, pending);
      });
      return true;
    } catch (error) {
      if (pending && this.echoes.get(file) === pending) {
        if (prior?.size) this.echoes.set(file, prior);
        else this.echoes.delete(file);
      }
      if (error === skipWrite) return false;
      throw error;
    }
  }

  private enqueue<T>(file: TFile, operation: () => Promise<T>, requireActive = false): Promise<T | undefined> {
    const previous = this.queues.get(file) ?? Promise.resolve();
    const next = previous.catch(() => {}).then(() => {
      if (this.active && this.app.vault.getFileByPath(file.path) === file) return operation();
      if (requireActive) throw new Error(this.messages.noteUnavailable);
    });
    this.queues.set(file, next);
    return next;
  }

  private updateHistoryPaths(oldPath: string, newPath?: string): void {
    let changed = false;
    for (const entry of this.history) {
      if (entry.missing || (entry.path !== oldPath && !entry.path.startsWith(oldPath + "/"))) continue;
      if (newPath === undefined) entry.missing = true;
      else entry.path = normalizePath(newPath + entry.path.slice(oldPath.length));
      changed = true;
    }
    if (changed) void this.persist();
  }

  async persist(): Promise<void> {
    const save = this.saving.catch(() => {}).then(() => this.saveData({
      rules: this.rules, history: this.history,
    }));
    this.saving = save;
    try {
      await save;
    } catch (error) {
      console.error("Property Reactions: could not save plugin data", error);
      new Notice(this.messages.saveFailed);
    }
  }
}

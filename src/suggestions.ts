import { AbstractInputSuggest, getAllTags, type App, type CachedMetadata } from "obsidian";
import { propertyValue, type Condition } from "./rules";
import { comparisonSuggestions, matchingSuggestions } from "./suggestion-values";

function sorted(values: Iterable<string>): string[] {
  return [...new Set(values)].sort((left, right) => left.localeCompare(right));
}

export class VaultSuggestions {
  private metadata?: CachedMetadata[];
  private propertyNames?: string[];
  private tags?: string[];
  private fileNames?: string[];
  private folders?: string[];
  private readonly propertyValues = new Map<string, string[]>();

  constructor(private readonly app: App) {}

  private indexedNotes(): CachedMetadata[] {
    // One lazy snapshot per editor. Obsidian has already read and indexed these notes.
    return this.metadata ??= this.app.vault.getMarkdownFiles()
      .flatMap((file) => this.app.metadataCache.getFileCache(file) ?? []);
  }

  properties(): string[] {
    if (this.propertyNames) return this.propertyNames;
    const names = new Map<string, string>();
    for (const cache of this.indexedNotes()) {
      for (const name of Object.keys(cache.frontmatter ?? {})) {
        const key = name.toLowerCase();
        if (name.trim() && !names.has(key)) names.set(key, name);
      }
    }
    return this.propertyNames = sorted(names.values());
  }

  comparisonValues(condition: Condition): readonly string[] {
    switch (condition.source) {
      case "tag":
        return this.tags ??= sorted(this.indexedNotes().flatMap((cache) => getAllTags(cache) ?? [])
          .map((tag) => "#" + tag.replace(/^#/, "").toLowerCase()));
      case "name":
        return this.fileNames ??= sorted(this.app.vault.getMarkdownFiles().map((file) => file.name));
      case "folder":
        return this.folders ??= sorted(this.app.vault.getAllFolders(true).map((folder) => folder.path));
      case "extension":
        return ["md"];
      case "property": {
        const property = condition.property.trim();
        if (!property) return [];
        const key = JSON.stringify([property, condition.operator]);
        const existing = this.propertyValues.get(key);
        if (existing) return existing;
        const values = sorted(this.indexedNotes().flatMap((cache) =>
          comparisonSuggestions(propertyValue(cache.frontmatter ?? {}, property), condition.operator)));
        this.propertyValues.set(key, values);
        return values;
      }
    }
  }
}

export class RuleInputSuggest extends AbstractInputSuggest<string> {
  constructor(
    app: App, input: HTMLInputElement, private readonly choices: () => readonly string[],
    private readonly update: (value: string) => void, private readonly normalize?: (text: string) => string,
  ) {
    super(app, input);
    this.limit = 30;
  }

  protected getSuggestions(query: string): string[] {
    return matchingSuggestions(this.choices(), query, this.limit, this.normalize);
  }

  renderSuggestion(value: string, el: HTMLElement): void {
    el.setText(value);
  }

  override selectSuggestion(value: string): void {
    this.setValue(value);
    this.update(value);
    this.close();
  }
}

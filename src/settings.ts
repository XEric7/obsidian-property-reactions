import { App, Modal, Notice, PluginSettingTab, setTooltip, Setting, type SettingDefinitionItem, type TextComponent } from "obsidian";
import type { Messages } from "./i18n";
import type PropertyReactions from "./main";
import type { Change } from "./main";
import {
  localTimestamp, newCondition, newGroup, newRule, operatorsBySource, operatorsFor, requiresValue, validRule,
  type Condition, type Connector, type Group, type Operator, type Rule, type Source, type ValueMode,
} from "./rules";
import { RuleInputSuggest, VaultSuggestions } from "./suggestions";

const sources = Object.keys(operatorsBySource) as Source[];
const valueExamples: Record<Source, string> = {
  property: "done", tag: "#task", name: "Meeting.md", folder: "Tasks/Work", extension: "md",
};

function describeGroup(group: Group, m: Messages): string {
  return group.rows.map(({ connector, node }, index) => {
    const prefix = index === 0 ? "" : ` ${m[connector]} `;
    if (node.kind === "group") return `${prefix}(${describeGroup(node, m)})`;
    const subject = node.source === "property" ? node.property : m.sources[node.source];
    const value = requiresValue(node.operator) ? ` ${node.value || '""'}` : "";
    return `${prefix}${subject} ${m.operators[node.operator]}${value}`;
  }).join("");
}

export class ReactionsSettings extends PluginSettingTab {
  constructor(app: App, private readonly plugin: PropertyReactions) {
    super(app, plugin);
  }

  override getSettingDefinitions(): SettingDefinitionItem[] {
    const m = this.plugin.messages;
    return [{
      type: "group" as const,
      heading: m.rules,
      desc: m.rulesDescription,
      items: [
        { name: m.addRule, action: () => this.addRule() },
        { name: m.history, action: () => this.openHistory() },
        ...this.ruleRows(),
      ],
    }];
  }

  private ruleRows() {
    const m = this.plugin.messages;
    return this.plugin.rules.map((rule) => ({
      name: rule.name,
      desc: m.ruleSummary(describeGroup(rule.when, m), rule.action.property, describeGroup(rule.onlyIf, m)),
      render: (setting: Setting) => this.renderRule(setting, rule),
    }));
  }

  private addRule(): void {
    this.edit(newRule(window.crypto.randomUUID()));
  }

  private openHistory(): void {
    new HistoryModal(this.app, this.plugin).open();
  }

  private renderRule(setting: Setting, rule: Rule): void {
    const m = this.plugin.messages;
    setting.addToggle((toggle) => toggle.setTooltip(rule.enabled ? m.disableRule(rule.name) : m.enableRule(rule.name))
      .setValue(rule.enabled)
      .onChange(async (enabled) => {
        rule.enabled = enabled;
        toggle.setTooltip(enabled ? m.disableRule(rule.name) : m.enableRule(rule.name));
        await this.plugin.persist();
      }))
      .addButton((button) => button.setButtonText(m.edit).onClick(() => this.edit(rule)))
      .addButton((button) => button.setButtonText(m.delete)
        .onClick(() => new DeleteRuleModal(this.app, m, rule.name, async () => {
          this.plugin.rules = this.plugin.rules.filter((item) => item !== rule);
          await this.plugin.persist();
          this.update();
        }).open()));
  }

  private edit(rule: Rule): void {
    new RuleModal(this.app, this.plugin.messages, structuredClone(rule), async (draft) => {
      const index = this.plugin.rules.indexOf(rule);
      if (index < 0) this.plugin.rules.push(draft);
      else this.plugin.rules[index] = draft;
      await this.plugin.persist();
      this.update();
    }).open();
  }
}

class DeleteRuleModal extends Modal {
  constructor(
    app: App, private readonly messages: Messages, private readonly ruleName: string,
    private readonly remove: () => Promise<void>,
  ) {
    super(app);
  }

  onOpen(): void {
    const m = this.messages;
    this.setTitle(m.deleteRule);
    this.contentEl.createEl("p", { text: m.confirmDelete(this.ruleName) });
    new Setting(this.contentEl)
      .addButton((button) => button.setButtonText(m.cancel).onClick(() => this.close()))
      .addButton((button) => button.setButtonText(m.delete).setDestructive().setCta()
        .onClick(async () => {
          this.close();
          await this.remove();
        }));
  }
}

class RuleModal extends Modal {
  private readonly vaultSuggestions: VaultSuggestions;
  private readonly inputSuggesters: RuleInputSuggest[] = [];

  constructor(
    app: App, private readonly messages: Messages, private readonly draft: Rule,
    private readonly save: (rule: Rule) => Promise<void>,
  ) {
    super(app);
    this.vaultSuggestions = new VaultSuggestions(app);
  }

  onOpen(): void {
    this.setTitle(this.draft.name ? this.messages.editRule : this.messages.addRule);
    this.modalEl.addClass("property-reactions-rule-modal");
    this.render();
  }

  onClose(): void {
    this.closeSuggestions();
    this.contentEl.empty();
  }

  private closeSuggestions(): void {
    for (const suggest of this.inputSuggesters.splice(0)) suggest.close();
  }

  private suggest(
    input: TextComponent, choices: () => readonly string[], update: (value: string) => void,
    normalize?: (text: string) => string,
  ): void {
    input.onChange(update);
    this.inputSuggesters.push(new RuleInputSuggest(this.app, input.inputEl, choices, update, normalize));
  }

  private render(focusCondition?: Condition): void {
    const el = this.contentEl;
    const rule = this.draft;
    const m = this.messages;
    this.closeSuggestions();
    el.empty();
    new Setting(el).setName(m.ruleName).addText((input) => input.setValue(rule.name)
      .setPlaceholder(m.exampleRuleName).onChange((value) => { rule.name = value; }));

    new Setting(el).setName(m.when).setDesc(m.whenHint).setHeading();
    this.renderGroup(el, rule.when, focusCondition);

    new Setting(el).setName(m.onlyIf).setDesc(m.onlyIfHint).setHeading();
    this.renderGroup(el, rule.onlyIf, focusCondition, true);
    if ([rule.when, rule.onlyIf].some(({ rows }) => rows.length > 1 || rows[0]?.node.kind === "group")) {
      el.createDiv({ cls: "setting-item-description", text: m.groupHint });
    }

    new Setting(el).setName(m.then).setHeading();
    new Setting(el).setName(m.targetProperty).addText((input) => {
      input.setValue(rule.action.property).setPlaceholder("completed");
      this.suggest(input, () => this.vaultSuggestions.properties(), (value) => { rule.action.property = value; });
    });
    new Setting(el).setName(m.valueToWrite).addDropdown((input) => input
      .addOption("fixed", m.fixedValue)
      .addOption("date", m.localDate)
      .addOption("datetime", m.localDateTime)
      .setValue(rule.action.mode).onChange((value) => {
        rule.action.mode = value as ValueMode;
        this.render();
      }));
    if (rule.action.mode === "fixed") {
      new Setting(el).setName(m.fixedValue).setDesc(m.valueHint)
        .addText((input) => input.setValue(rule.action.value)
          .onChange((value) => { rule.action.value = value; }));
    }

    new Setting(el)
      .addButton((button) => button.setButtonText(m.cancel).onClick(() => this.close()))
      .addButton((button) => button.setButtonText(m.saveRule).setCta().onClick(async () => {
        rule.name = rule.name.trim();
        rule.action.property = rule.action.property.trim();
        if (!validRule(rule)) {
          new Notice(m.invalidRule);
          return;
        }
        this.close();
        await this.save(rule);
      }));
  }

  private renderGroup(container: HTMLElement, group: Group, focusCondition?: Condition, allowEmpty = false): void {
    const m = this.messages;
    for (const [index, row] of group.rows.entries()) {
      const nested = row.node.kind === "group";
      const box = container.createDiv({ cls: nested ? "property-reactions-group" : "property-reactions-condition" });
      const setting = new Setting(box).setClass("property-reactions-expression-row");
      if (index > 0) {
        setting.addDropdown((input) => {
          input.selectEl.setAttribute("aria-label", m.conditionConnector);
          input.addOption("and", m.and).addOption("or", m.or).setValue(row.connector)
            .onChange((value) => { row.connector = value as Connector; });
        });
      }
      if (row.node.kind === "group") {
        setting.controlEl.createSpan({ cls: "property-reactions-group-label", text: m.group });
      } else {
        this.renderCondition(setting, row.node, row.node === focusCondition);
      }
      if (allowEmpty || group.rows.length > 1) {
        setting.addExtraButton((button) => button.setIcon("x")
          .setTooltip(nested ? m.removeGroup : m.removeCondition).onClick(() => {
            group.rows.splice(index, 1);
            if (group.rows[0]) group.rows[0].connector = "and";
            this.render();
          }));
      }
      if (row.node.kind === "group") this.renderGroup(box, row.node, focusCondition);
    }
    new Setting(container).setClass("property-reactions-expression-row")
      .addButton((button) => button.setButtonText(m.addCondition).onClick(() => {
        group.rows.push({ connector: "and", node: newCondition() });
        this.render();
      }))
      .addButton((button) => button.setButtonText(m.addGroup).onClick(() => {
        group.rows.push({ connector: "and", node: newGroup() });
        this.render();
      }));
  }

  private renderCondition(setting: Setting, condition: Condition, focus: boolean): void {
    const m = this.messages;
    setting.addDropdown((input) => {
      input.selectEl.setAttribute("aria-label", m.conditionSource);
      for (const source of sources) input.addOption(source, m.sources[source]);
      input.setValue(condition.source).onChange((value) => {
        condition.source = value as Source;
        if (!operatorsFor(condition.source).includes(condition.operator)) condition.operator = "equals";
        condition.value = "";
        this.render(condition);
      });
    });
    if (condition.source === "property") {
      setting.addText((input) => {
        input.inputEl.setAttribute("aria-label", m.propertyName);
        input.setValue(condition.property).setPlaceholder("status");
        this.suggest(input, () => this.vaultSuggestions.properties(), (value) => { condition.property = value.trim(); });
        if (focus) input.inputEl.focus();
      });
    }
    setting.addDropdown((input) => {
      input.selectEl.setAttribute("aria-label", m.conditionOperator);
      for (const operator of operatorsFor(condition.source)) input.addOption(operator, m.operators[operator]);
      input.setValue(condition.operator).onChange((value) => {
        condition.operator = value as Operator;
        this.render();
      });
    });
    if (requiresValue(condition.operator)) {
      setting.addText((input) => {
        input.inputEl.setAttribute("aria-label", m.comparisonValue);
        input.setValue(condition.value).setPlaceholder(valueExamples[condition.source]);
        if (condition.source === "property") setTooltip(input.inputEl, m.valueHint);
        this.suggest(input, () => this.vaultSuggestions.comparisonValues(condition),
          (value) => { condition.value = value; }, (text) => {
            const lower = text.toLowerCase();
            if (condition.source === "tag") return lower.replace(/^#/, "");
            if (condition.source === "extension") return lower.replace(/^\./, "");
            if (condition.source === "folder") return lower.replace(/\\/g, "/");
            return lower;
          });
        if (focus && condition.source !== "property") input.inputEl.focus();
      });
    }
  }
}

export class HistoryModal extends Modal {
  private page = 0;
  private readonly pageSize = 20;

  constructor(app: App, private readonly plugin: PropertyReactions) {
    super(app);
  }

  onOpen(): void {
    this.setTitle(this.plugin.messages.historyTitle);
    this.render();
  }

  private render(): void {
    const el = this.contentEl;
    const m = this.plugin.messages;
    el.empty();
    const count = this.plugin.history.length;
    if (count === 0) {
      el.createEl("p", { text: m.emptyHistory });
      return;
    }
    const pages = Math.ceil(count / this.pageSize);
    const end = count - this.page * this.pageSize;
    const entries = this.plugin.history.slice(Math.max(0, end - this.pageSize), end).reverse();
    for (const change of entries) this.renderChange(change);
    if (pages > 1) {
      new Setting(el).setName(m.page(this.page + 1, pages))
        .addButton((button) => button.setButtonText(m.previousPage).setDisabled(this.page === 0)
          .onClick(() => { this.page--; this.render(); }))
        .addButton((button) => button.setButtonText(m.nextPage).setDisabled(this.page + 1 >= pages)
          .onClick(() => { this.page++; this.render(); }));
    }
  }

  private renderChange(change: Change): void {
    const m = this.plugin.messages;
    const date = new Date(change.time);
    const time = Number.isNaN(date.getTime()) ? change.time : localTimestamp(date).replace("T", " ");
    const desc = createFragment();
    desc.append(`${time} · ${change.rule}`);
    desc.createEl("br");
    desc.createEl("code", { text: change.property });
    desc.append(" · ");
    desc.createEl("code", { text: change.before === null ? m.absentProperty : this.displayValue(change.before) });
    desc.append(" → ");
    desc.createEl("code", { text: this.displayValue(change.after) });
    const setting = new Setting(this.contentEl).setName(change.path).setDesc(desc);
    if (change.undoneAt) setting.addButton((button) => button.setButtonText(m.undone).setDisabled(true));
    else if (change.missing) setting.addButton((button) => button.setButtonText(m.noteDeleted).setDisabled(true));
    else setting.addButton((button) => button.setButtonText(m.undo)
      .setDisabled(!this.plugin.canUndo(change))
      .setTooltip(m.undoHint)
      .onClick(async () => {
        button.setDisabled(true);
        try {
          await this.plugin.undo(change);
          new Notice(m.undoSuccess);
        } catch (error) {
          new Notice(error instanceof Error ? error.message : m.undoFailed);
        }
        this.render();
      }));
  }

  private displayValue(yaml: string): string {
    return yaml.replace(/^value: ?/, "").trim() || "null";
  }
}

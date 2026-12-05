import { App, Modal, normalizePath, Notice, PluginSettingTab, requireApiVersion, Setting, type SettingDefinitionItem } from "obsidian";
import type { Messages } from "./i18n";
import type PropertyReactions from "./main";
import type { Change } from "./main";
import { localTimestamp, newRule, validRule, type Condition, type Operator, type Rule, type ValueMode } from "./rules";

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

  override display(): void {
    // Older Obsidian versions call display() instead of reading the definitions.
    const { containerEl } = this;
    const m = this.plugin.messages;
    containerEl.empty();
    new Setting(containerEl).setName(m.rules).setDesc(m.rulesDescription).setHeading();
    new Setting(containerEl)
      .addButton((button) => button.setButtonText(m.addRule).setCta().onClick(() => this.addRule()))
      .addButton((button) => button.setButtonText(m.history).onClick(() => this.openHistory()));
    for (const row of this.ruleRows()) {
      const setting = new Setting(containerEl).setName(row.name).setDesc(row.desc);
      row.render(setting);
    }
  }

  private ruleRows() {
    const m = this.plugin.messages;
    return this.plugin.rules.map((rule) => {
      const trigger = rule.trigger.kind === "value"
        ? m.changesTo(rule.trigger.property, rule.trigger.value || '""')
        : m.allTriggerConditions(rule.trigger.conditions.length);
      return {
        name: rule.name,
        desc: m.ruleSummary(trigger, rule.action.property),
        render: (setting: Setting) => this.renderRule(setting, rule),
      };
    });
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
          this.refreshRows();
        }).open()));
  }

  private refreshRows(): void {
    if (requireApiVersion("1.13.0")) this.update();
    else this.display();
  }

  private edit(rule: Rule): void {
    new RuleModal(this.app, this.plugin.messages, structuredClone(rule), async (draft) => {
      const index = this.plugin.rules.indexOf(rule);
      if (index < 0) this.plugin.rules.push(draft);
      else this.plugin.rules[index] = draft;
      await this.plugin.persist();
      this.refreshRows();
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
      .addButton((button) => button.setButtonText(m.delete).setWarning()
        .onClick(async () => {
          this.close();
          await this.remove();
        }));
  }
}

class RuleModal extends Modal {
  constructor(
    app: App, private readonly messages: Messages, private readonly draft: Rule,
    private readonly save: (rule: Rule) => Promise<void>,
  ) {
    super(app);
  }

  onOpen(): void {
    this.setTitle(this.draft.name ? this.messages.editRule : this.messages.addRule);
    this.render();
  }

  private render(): void {
    const el = this.contentEl;
    const rule = this.draft;
    const m = this.messages;
    el.empty();
    new Setting(el).setName(m.ruleName).addText((input) => input.setValue(rule.name)
      .setPlaceholder(m.exampleRuleName).onChange((value) => { rule.name = value; }));

    new Setting(el).setName(m.when).setHeading();
    new Setting(el).setName(m.triggerType).addDropdown((input) => input
      .addOption("value", m.triggerValue)
      .addOption("conditions", m.triggerConditions)
      .setValue(rule.trigger.kind).onChange((value) => {
        rule.trigger.kind = value as Rule["trigger"]["kind"];
        this.render();
      }));
    if (rule.trigger.kind === "value") {
      new Setting(el).setName(m.propertyName).addText((input) => input.setValue(rule.trigger.property)
        .setPlaceholder("status").onChange((value) => { rule.trigger.property = value; }));
      new Setting(el).setName(m.targetValue).setDesc(m.valueHint)
        .addText((input) => input.setValue(rule.trigger.value).setPlaceholder("done")
          .onChange((value) => { rule.trigger.value = value; }));
    } else {
      this.renderConditions(rule.trigger.conditions, m.addTriggerCondition);
    }

    new Setting(el).setName(m.and).setHeading();
    new Setting(el).setName(m.folder).setDesc(m.folderHint)
      .addText((input) => input.setValue(rule.scope.folder).setPlaceholder("Tasks")
        .onChange((value) => { rule.scope.folder = value; }));
    new Setting(el).setName(m.tag).setDesc(m.tagHint)
      .addText((input) => input.setValue(rule.scope.tag).setPlaceholder("#task")
        .onChange((value) => { rule.scope.tag = value; }));
    this.renderConditions(rule.guards, m.addGuard);

    new Setting(el).setName(m.then).setHeading();
    new Setting(el).setName(m.targetProperty).addText((input) => input.setValue(rule.action.property)
      .setPlaceholder("completed").onChange((value) => { rule.action.property = value; }));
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
        const folder = rule.scope.folder.trim();
        rule.scope.folder = folder ? normalizePath(folder).replace(/^\/+|\/+$/g, "") : "";
        rule.scope.tag = rule.scope.tag.trim().replace(/^#/, "");
        rule.trigger.property = rule.trigger.property.trim();
        rule.action.property = rule.action.property.trim();
        for (const condition of [...rule.trigger.conditions, ...rule.guards]) {
          condition.property = condition.property.trim();
        }
        if (!validRule(rule)) {
          new Notice(m.invalidRule);
          return;
        }
        this.close();
        await this.save(rule);
      }));
  }

  private renderConditions(conditions: Condition[], addLabel: string): void {
    const m = this.messages;
    for (const [index, condition] of conditions.entries()) {
      const setting = new Setting(this.contentEl).setName(m.condition(index + 1))
        .addText((input) => input.setValue(condition.property).setPlaceholder(m.propertyName)
          .onChange((value) => { condition.property = value; }))
        .addDropdown((input) => input
          .addOption("equals", m.equals).addOption("not-equals", m.notEquals).addOption("empty", m.empty)
          .setValue(condition.operator).onChange((value) => {
            condition.operator = value as Operator;
            this.render();
          }));
      if (condition.operator !== "empty") {
        setting.addText((input) => input.setValue(condition.value).setPlaceholder(m.comparisonValue)
          .onChange((value) => { condition.value = value; }));
      }
      setting.addExtraButton((button) => button.setIcon("trash-2").setTooltip(m.removeCondition).onClick(() => {
        conditions.splice(index, 1);
        this.render();
      }));
    }
    new Setting(this.contentEl).setDesc(m.allConditionsHint).addButton((button) => button
      .setButtonText(addLabel).onClick(() => {
        conditions.push({ property: "", operator: "equals", value: "" });
        this.render();
      }));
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

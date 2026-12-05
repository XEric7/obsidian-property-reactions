# Property Reactions

[简体中文](README.zh-CN.md)

Property Reactions updates a Markdown note’s properties when its rule starts matching. Edit properties in the note or a native Bases table, change tags, or rename or move a note. The plugin reacts to file and metadata events for affected notes.

## Interface language

Property Reactions follows Obsidian’s language setting. Chinese locales use Simplified Chinese, and all other locales use English. Reload Obsidian after changing its language.

## Manual installation

Property Reactions 0.1.2 and newer require Obsidian 1.13.0 or later.

1. Download `main.js`, `manifest.json`, and `styles.css` from [GitHub Releases](https://github.com/XEric7/obsidian-property-reactions/releases). To build from source, run `npm ci` and `npm run build`.
2. Copy the files to `.obsidian/plugins/property-reactions/` in your vault.
3. Enable Property Reactions in **Settings → Community plugins**. A fresh install has no rules, and new rules are disabled by default.

## Example rule

Go to **Settings → Property Reactions**, add a rule with these settings, then enable it.

| Step | Configuration |
| --- | --- |
| Trigger conditions | Property `status` equals `done` |
| Only if | Tag equals `#task` AND Property `completed` is empty |
| Then | Set `completed` to the current local date or date and time |

Each new rule starts with one trigger condition and an empty **Only if** section. Both sections support **AND**, **OR** and nested **Groups** as parentheses. For example, use `status equals done OR status equals closed` as the trigger and `(tag equals #task OR folder is in or below Projects) AND completed is empty` under **Only if**. At each level, AND is evaluated before OR.

**Trigger conditions** must change from false to true after an edit. **Only if** checks whether the note is eligible at that moment. Leave it empty to allow any note. In the table example, adding `#task` or clearing `completed` on a note already marked `done` leaves the trigger unchanged. Obsidian’s first available snapshot establishes the baseline when there is no known previous state. Rules from 0.1.x keep their original triggers, with folder, tag and additional conditions carried over to **Only if**.

- **Property** reads YAML. **Contains** matches a substring in text or an exact, typed item in a list. Properties also support numeric comparisons and checks for emptiness. Missing properties, `null`, blank strings, and empty lists count as empty. Enter JSON for typed values or use double quotes to force text.
- **Tag** reads YAML and inline tags. **Equals** matches a complete tag, and **Contains** matches text anywhere in a tag. Tag matching ignores case and an optional leading `#`.
- **File name** includes the extension. **Current folder** is the note’s parent folder path relative to the vault. Choose **Is in or below** to include its subfolders. **Extension** accepts either `md` or `.md`. Actions write YAML on Markdown notes.
- The rule editor suggests existing property names, matching values for the selected property, tags, folders, and Markdown filenames. Type to filter, then use the arrow keys and Enter or click a suggestion. You can also enter a custom value.
- Dates use the device’s local clock and are written as `YYYY-MM-DD` or `YYYY-MM-DDTHH:mm:ss`. If multiple rules match the same event and target the same property, the first applicable write in settings order wins. Plugin writes and undo operations do not trigger other rules.

## Change history and undo

Open **Change history** in plugin settings or run **Property Reactions: View change history** from the command palette. Each entry shows the timestamp, rule, note path, property, and its previous and new values. Rules and history are saved in the plugin’s data file for the current vault.

Undo restores the previous value or removes the property if it was initially absent. To undo several changes to the same property in one note, start with the latest entry. If the current value differs from the recorded written value, undo leaves the current value intact. Renaming a note while the plugin is running updates its history entries.

Rule evaluation, property updates, and change history all stay in the vault. The source code is available under the [MIT license](LICENSE).

## Development and testing

Use Node.js 22 or later. Run `npm test` for automated tests, `npm run build` for type checking and bundling, and `npm run dev` to rebuild while editing.

For a manual check, create sample notes in a separate test vault. Change `status` from `in-progress` to `done` in Bases and in the note Properties, then inspect the YAML. Also check notes already marked `done`, a note with an existing `completed` value, and notes outside the tag or folder scope. Finally, undo a write from the change history.

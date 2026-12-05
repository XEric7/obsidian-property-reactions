# Property Reactions

[简体中文](README.zh-CN.md)

Property Reactions updates a note property when another YAML property changes. Edit a property in Obsidian’s note Properties or in a native Bases table to trigger a rule. The plugin listens for file and metadata events and processes only the changed note, with no polling or vault-wide scans.

## Interface language

Property Reactions follows Obsidian’s language setting. Chinese locales use Simplified Chinese, and all other locales use English. Reload Obsidian after changing its language.

## Manual installation

Property Reactions 0.1.2 and newer require Obsidian 1.13.0 or later.

1. Download `main.js` and `manifest.json` from [GitHub Releases](https://github.com/XEric7/obsidian-property-reactions/releases). To build from source, run `npm ci` and `npm run build`.
2. Copy both files to `.obsidian/plugins/property-reactions/` in your vault.
3. Enable Property Reactions in **Settings → Community plugins**. A fresh install has no rules, and new rules are disabled by default.

## Example rule

Go to **Settings → Property Reactions**, add a rule with these settings, then enable it.

| Step | Configuration |
| --- | --- |
| When | `status` changes to `done` |
| And | The note has the `#task` tag, and `completed` is empty |
| Then | Set `completed` to the current local date or date and time |

This rule writes only when `status` transitions to `done` and the other requirements are met. Opening an existing note, editing its body, adding the tag, or clearing `completed` on an already completed task does not backfill the date. If Obsidian has no previous metadata for the note, the first event establishes the baseline.

- **When** can also watch for a group of property conditions that has just become true. All conditions in that group must be true. **And** checks the additional conditions at write time. Available operators are **Equals**, **Does not equal**, and **Is empty**.
- Folder paths are relative to the vault and include subfolders. Tag matching uses the full name and supports YAML and inline tags. When you specify both a folder and a tag, both must match.
- **Is empty** matches missing properties, `null`, blank strings, and empty lists. `false` and `0` are valid values. Enter plain text directly, or use JSON for numbers, booleans, and lists. Use double quotes to treat values such as `"true"` or `"123"` as text.
- Dates use the device’s local clock and are written as `YYYY-MM-DD` or `YYYY-MM-DDTHH:mm:ss`. If multiple rules match the same event and target the same property, the first applicable write in settings order wins. Plugin writes and undo operations do not trigger other rules.

## Change history and undo

Open **Change history** in plugin settings or run **Property Reactions: View change history** from the command palette. Each entry shows the timestamp, rule, note path, property, and its previous and new values. Rules and history are saved in the plugin’s data file for the current vault.

Undo restores the previous value or removes the property if it was initially absent. To undo several changes to the same property in one note, start with the latest entry. If the current value differs from the recorded written value, undo leaves the current value intact. Renaming a note while the plugin is running updates its history entries.

Rule evaluation, property updates, and change history all stay in the vault. The source code is available under the [MIT license](LICENSE).

## Development and testing

Use Node.js 22 or later. Run `npm test` for automated tests, `npm run build` for type checking and bundling, and `npm run dev` to rebuild while editing.

For a manual check, create sample notes in a separate test vault. Change `status` from `in-progress` to `done` in Bases and in the note Properties, then inspect the YAML. Also check notes already marked `done`, a note with an existing `completed` value, and notes outside the tag or folder scope. Finally, undo a write from the change history.

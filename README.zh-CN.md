# Property Reactions

[English](README.md)

当 Obsidian 笔记的 YAML 属性发生变化时，按规则更新同一篇笔记的属性。原生 Bases 表格和笔记属性区都可触发规则。插件监听 Obsidian 的文件和元数据事件，只处理发生变化的笔记，无需轮询或全库扫描。

## 界面语言

插件界面跟随 Obsidian 的语言。中文语言选项使用简体中文，其余语言使用英文。切换 Obsidian 语言后，重新加载应用即可。

## 安装

Property Reactions 0.1.2 及以上版本要求 Obsidian 1.13.0 或更新版本。

1. 从 [GitHub Releases](https://github.com/XEric7/obsidian-property-reactions/releases) 下载 `main.js` 和 `manifest.json`。如需从源码构建，在项目目录运行 `npm ci` 和 `npm run build`。
2. 将两个文件复制到目标 Vault 的 `.obsidian/plugins/property-reactions/`。
3. 在 Obsidian 的「设置 → 第三方插件」中启用 Property Reactions。插件初次安装时没有规则，新建规则也默认关闭。

## 示例规则

在「设置 → Property Reactions」中新增一条规则，填写以下内容并启用。

| 部分 | 配置 |
| --- | --- |
| 当 | `status` 变为 `done` |
| 且 | 标签为 `#task`，附加条件为 `completed` 为空 |
| 则 | 将 `completed` 设为当前本地日期或日期时间 |

从其他值改成 `done` 时，插件才会写入。打开历史笔记、只改正文、仅补上标签，或只清空历史笔记的 `completed`，都不会让这条示例规则补填。第一次收到一篇笔记的属性事件时，如果 Obsidian 没有提供可用的旧值，插件会从那次事件建立基线。

- 「当」也可以设置为一组属性条件从不全满足变为全部满足。「且」中的附加条件需要在写入时全部满足。可用运算符为等于、不等于和为空。
- 文件夹范围使用相对于 Vault 的路径，包含子文件夹。标签匹配完整名称，支持 YAML 标签和正文标签。同时填写时，文件夹和标签都要匹配。
- 「为空」匹配缺失的属性、`null`、空白字符串和空列表。`false` 与 `0` 是有效值。普通文字可直接输入。数字、布尔值和列表可用 JSON，双引号可将 `"true"` 或 `"123"` 指定为文字。
- 日期和日期时间使用设备本地时钟，格式为 `YYYY-MM-DD` 和 `YYYY-MM-DDTHH:mm:ss`。同次事件有多条规则写入同一属性时，按设置列表的顺序采用第一条有效写入。插件写入和撤销不会触发连锁反应。

## 修改记录和撤销

从插件设置的「修改记录」或命令面板里的「Property Reactions: 查看修改记录」打开历史。每条记录显示写入时间、规则、笔记路径、属性和前后值。规则与历史保存在当前 Vault 的插件数据文件中，重启后可继续查看和撤销。

撤销会恢复原值。如果当时没有该属性，撤销会删除该属性。同一笔记的同一属性有多条记录时，从最新一条开始撤销。若属性已被修改且当前值与记录不同，撤销会保留当前值。运行期间发生的文件重命名会同步到历史记录。

规则判断、属性更新和修改记录都在 Vault 内完成。源代码采用 [MIT 许可证](LICENSE)。

## 开发和验收

使用 Node.js 22 或更新版本。运行 `npm test` 检查规则逻辑，运行 `npm run build` 检查类型并打包。开发时可运行 `npm run dev` 监听代码改动。

在空白测试 Vault 中添加几篇示例笔记。分别从 Bases 和笔记属性区把 `status` 从 `in-progress` 改为 `done`，检查 Markdown 文件的 YAML。另用已是 `done`、已有 `completed`、标签不符和文件夹不符的笔记检查保护条件，并从修改记录中撤销一次写入。

# Property Reactions

[English](README.md)

规则开始匹配时，自动更新同一篇 Obsidian Markdown 笔记的属性。可通过笔记属性区或原生 Bases 表格修改属性，也可修改标签、重命名或移动笔记。插件监听文件和元数据事件，只处理受影响的笔记。

## 界面语言

插件界面跟随 Obsidian 的语言。中文语言选项使用简体中文，其余语言使用英文。切换 Obsidian 语言后，重新加载应用即可。

## 安装

Property Reactions 0.1.2 及以上版本要求 Obsidian 1.13.0 或更新版本。

1. 从 [GitHub Releases](https://github.com/XEric7/obsidian-property-reactions/releases) 下载 `main.js`、`manifest.json` 和 `styles.css`。如需从源码构建，在项目目录运行 `npm ci` 和 `npm run build`。
2. 将这些文件复制到目标 Vault 的 `.obsidian/plugins/property-reactions/`。
3. 在 Obsidian 的「设置 → 第三方插件」中启用 Property Reactions。插件初次安装时没有规则，新建规则也默认关闭。

## 示例规则

在「设置 → Property Reactions」中新增一条规则，填写以下内容并启用。

| 部分 | 配置 |
| --- | --- |
| 当 | 属性 `status` 等于 `done` 且标签等于 `#task` 且属性 `completed` 为空 |
| 则 | 将 `completed` 设为当前本地日期或日期时间 |

新规则默认只有一个条件。可用「且」「或」连接更多条件，也可添加分组作为括号，例如「（`status` 等于 `done` 或 `status` 等于 `closed`）且标签等于 `#task`」。每一层先算「且」，再算「或」。

整条「当」表达式从不满足变为满足时触发。以上示例可以在状态变化、补上标签或清空原完成日期时开始匹配。如果 Obsidian 没有旧值，插件用第一次已知的状态作为基线。从 0.1.x 升级的规则继续沿用原触发方式，修改「当」表达式后才使用新的触发方式。

- 「属性」读取 YAML。「包含」对文字匹配子串，对列表匹配类型和值均相同的元素。属性也支持数字大小比较及空值判断。属性缺失、`null`、空白字符串和空列表都算空。用 JSON 输入带类型的值，用双引号指定文字。
- 「标签」读取 YAML 和正文标签。「等于」匹配完整标签，「包含」匹配标签中的文字，忽略大小写和可选的 `#` 前缀。
- 「文件名」包含扩展名。「当前文件夹」是 Vault 内的直接父文件夹路径，选「位于此文件夹或其子文件夹」可包含下级目录。「扩展名」可填 `md` 或 `.md`。动作写入 Markdown 笔记的 YAML。
- 日期和日期时间使用设备本地时钟，格式为 `YYYY-MM-DD` 和 `YYYY-MM-DDTHH:mm:ss`。同次事件有多条规则写入同一属性时，按设置列表的顺序采用第一条有效写入。插件写入和撤销不会触发连锁反应。

## 修改记录和撤销

从插件设置的「修改记录」或命令面板里的「Property Reactions: 查看修改记录」打开历史。每条记录显示写入时间、规则、笔记路径、属性和前后值。规则与历史保存在当前 Vault 的插件数据文件中，重启后可继续查看和撤销。

撤销会恢复原值。如果当时没有该属性，撤销会删除该属性。同一笔记的同一属性有多条记录时，从最新一条开始撤销。若属性已被修改且当前值与记录不同，撤销会保留当前值。运行期间发生的文件重命名会同步到历史记录。

规则判断、属性更新和修改记录都在 Vault 内完成。源代码采用 [MIT 许可证](LICENSE)。

## 开发和验收

使用 Node.js 22 或更新版本。运行 `npm test` 检查规则逻辑，运行 `npm run build` 检查类型并打包。开发时可运行 `npm run dev` 监听代码改动。

在空白测试 Vault 中添加几篇示例笔记。分别从 Bases 和笔记属性区把 `status` 从 `in-progress` 改为 `done`，检查 Markdown 文件的 YAML。另用已是 `done`、已有 `completed`、标签不符和文件夹不符的笔记检查保护条件，并从修改记录中撤销一次写入。

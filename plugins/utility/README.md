# plugins/utility

通用工具类插件。

> 新插件请复制 `templates/` 下对应脚手架到本目录的类别文件夹，并在这里登记入口。

## 已登记插件

| 插件 | 入口 | 说明 |
| --- | --- | --- |
| `dsh-workbuddy-bridge/` | [README](dsh-workbuddy-bridge/README.md) | dsh ↔ WorkBuddy 会话/历史离线桥接：本地直读、自包含 HTML、无网络传输 |

## 目录规范

```
plugins/utility/<plugin-name>/
├── README.md
├── package.json
├── cordis.patch.yml
├── index.js
├── selftest.mjs
└── src/
```

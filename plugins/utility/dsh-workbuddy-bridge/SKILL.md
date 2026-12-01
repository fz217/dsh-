---
name: dsh-workbuddy-bridge
description: 读取并互通 DeepSeek Harness(dsh) 与 WorkBuddy 的会话/历史记录。用于查询 dsh 会话、读取 WorkBuddy 会话元数据、全文检索、导出 Markdown/JSON、打开本地 Web 界面。触发词：dsh 会话、WorkBuddy 历史、会话互通、导出聊天记录、桥接插件。
---

# dsh ↔ WorkBuddy 会话桥

本 Skill 提供 dsh 与 WorkBuddy 聊天/会话数据的本地读取与互通能力。所有数据只在本机读取，不上传。

## 何时使用

- 用户要查 dsh 的会话列表、历史消息、工具调用记录
- 用户要查 WorkBuddy 的会话列表、标题、工作目录、模型等元数据
- 用户要跨两边搜索关键词、导出聊天记录
- 用户要打开带界面的桥接工具（生成离线 HTML，file:// 打开）

## 命令

在本 Skill 目录执行（`<skillDir>` 为本文件所在目录）：

```bash
node <skillDir>/bin/dshwb.js status
node <skillDir>/bin/dshwb.js list -s dsh -n 50
node <skillDir>/bin/dshwb.js list -s workbuddy -q 党建 --json
node <skillDir>/bin/dshwb.js show <会话ID> -s dsh --md
node <skillDir>/bin/dshwb.js export --out <输出文件> --format md -s dsh -q 关键词
node <skillDir>/bin/dshwb.js ui [--out <文件>] [--no-open]
npm install -g dsh-workbuddy-bridge && dshwb install
```

如果已全局安装 npm 包，可直接用 `dshwb`。

## 数据源

- dsh：`~/.dsh/sessions/**/session*.jsonl[.zstd]`，支持 zstd 多帧与打包分片解码
- WorkBuddy：`~/.workbuddy/workbuddy.db` 的 `sessions` 表 + 侧栏标题快照
- WorkBuddy 消息正文：不落在本地数据库。把导出的 JSONL 文件放进 `~/.workbuddy/exports/bridge/`（或设置 `WORKBUDDY_EXPORT_DIR`）即可显示完整正文。每行格式：`{"sessionId":"...","role":"user","content":"...","time":123}`

## 环境变量

- `DSH_HOME`：默认 `~/.dsh`
- `WORKBUDDY_HOME`：默认 `~/.workbuddy`
- `WORKBUDDY_EXPORT_DIR`：追加的 WorkBuddy 消息导出目录

## 注意

- WorkBuddy 数据库可能被客户端占用；本工具始终以只读方式打开。
- dsh 会话的 zstd 文件由多个独立帧拼接，读取时按帧切分并校验 JSONL，不改动原文件。
- 同一个 dsh 会话不要双开写入；本工具只读，不产生 seq gap。
- 全程本地直读，不启动 HTTP 服务、不监听端口、不发起网络请求；界面数据是生成时的快照，需要更新时重新运行 `dshwb ui`。

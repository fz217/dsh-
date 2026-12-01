# dsh-workbuddy-bridge

一个 npm 包，同时提供：

1. **离线自包含 HTML 界面**：浏览、搜索、导出 dsh 与 WorkBuddy 会话。数据内嵌在单个 HTML 中，用 `file://` 打开，**不启动 HTTP 服务、不监听端口、不发起任何网络请求**
2. **CLI**：`dshwb status / list / show / export / ui / install`
3. **dsh 插件**：作为 Cordis 插件加载，暴露 `ctx.dshWorkbuddyBridge`
4. **WorkBuddy Skill**：安装到 `~/.workbuddy/skills/dsh-workbuddy-bridge/`，WorkBuddy 可直接调用

## 安装

```bash
npm install -g dsh-workbuddy-bridge
dshwb install            # 同时安装 dsh 插件 + WorkBuddy Skill
dshwb ui                 # 生成离线 HTML 并打开（默认桌面 dsh-workbuddy-bridge.html）
dshwb ui --out D:\bridge.html --no-open   # 指定输出位置，不自动打开
```

也可以分别安装：

```bash
dshwb install --target workbuddy
dshwb install --target dsh --profile web
```

dsh 侧也支持发布后按插件方式安装：

```bash
dsh plugin --profile web add npm:dsh-workbuddy-bridge
```

## 功能

- 解析 dsh 的 `session.v4.jsonl.zstd`（多 zstd 帧拼接）、`session.jsonl.zstd`、原始 `.jsonl`
- 还原 `user/message`、`assistant/message`、`tool/result`、`system/message`、`developer/message`、`agent/inbox/spliced`
- 支持 `text-chunks` 等打包分片事件兜底解码
- 读取 WorkBuddy `workbuddy.db` 会话元数据 + 侧栏标题
- 跨两端统一检索、按时间排序、导出 Markdown / JSON
- 只读访问，不修改任何原始会话文件
- 全程本地直读：SQLite / JSONL 用 Node 直接读，界面是内嵌数据的单文件 HTML，无 socket、无 fetch、无外部 CDN

## WorkBuddy 正文说明

WorkBuddy 客户端的会话正文不在本地 SQLite 中（数据库仅保存会话元数据）。要显示 WorkBuddy 的完整消息历史，请导出 JSONL 文件到：

```
~/.workbuddy/exports/bridge/
```

每行一条消息：

```json
{"sessionId":"会话ID","role":"user","content":"消息内容","time":1796000000000}
```

也可用 `WORKBUDDY_EXPORT_DIR` 指定额外目录。未导入正文时，界面会显示“仅元数据”。数据是生成 HTML 时的快照，更新后重新运行 `dshwb ui`。

## 环境变量

| 变量 | 说明 | 默认 |
| --- | --- | --- |
| `DSH_HOME` | dsh 数据目录 | `~/.dsh` |
| `WORKBUDDY_HOME` | WorkBuddy 数据目录 | `~/.workbuddy` |
| `WORKBUDDY_EXPORT_DIR` | WorkBuddy 消息导出目录 | 无 |

## 开发

```bash
npm test
npm run pack:check
```

## License

MIT

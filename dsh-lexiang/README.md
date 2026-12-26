# dsh-lexiang

DeepSeek Harness（dsh）插件：让模型直接搜索、读取、创建、更新乐享知识库，并上传本地文件。**v1.1.0 起自带 UI 弹窗与站内控制台**。

令牌由 DSH 凭据库或环境变量提供，不发给浏览器，不提交到仓库。

## 右侧栏（v1.2.0）

打开会话顶部的「乐享」，或从右侧栏「＋」选择「乐享」。侧栏默认列出个人知识库的真实文件和文件夹，也可切换到团队知识库或搜索。v1.2.1 起，点击 `.md`、`.markdown` 或乐享在线页面会在原侧栏内显示正文，不跳转。点击「返回列表」回到原目录并恢复滚动位置。附件按纯文本显示 Markdown 原文；其他附件仍在乐享网页打开。目录浏览和预览只读，仅面向本机桌面端。升级到集成版后，无需另装 `dsh-lexiang-sidebar`；如果已有独立侧栏插件，可将其停用以免入口重复。

## 自动令牌与在线状态（v1.3.0）

- **自动同步本机 WorkBuddy 乐享令牌**：本机已安装并登录 WorkBuddy「乐享」连接器时，插件会自动从连接器本地加密存储中读取有效 token，同步到 DSH 凭据库（热生效，不落明文临时文件）。未使用 WorkBuddy 时自动回退到 DSH 凭据或环境变量 `LEXIANG_TOKEN` / `COMPANY_FROM`。
- **401 自愈重试**：工具调用遇到 HTTP 401 或乐享业务 `code:401` 时，自动重新同步令牌（排除当前失效值）并重试一次；后台每 60 秒做轻量有效性检查。
- **在线实测状态**：`lexiang_status` 与 `GET /api/dsh-lexiang/status` 改为实时调用 `whoami` 探测（带 15s 内部缓存 / UI 强制刷新），返回组织名、连接状态与同步诊断。
- **手动强刷令牌**：`POST /api/dsh-lexiang/sync-token`（仅允许本机回环 + 同源请求，不返回明文 token）。
- **附件 .md 预览与签名下载修复**：兼容 `file_download_file` 的 `structuredContent.url` 结构，右侧栏可直读 `.md` / `.markdown` 附件原文。
- **检索/正文输出瘦身**：`lexiang_search` 默认返回结构化 `items` 数组（含标题、entry_id、score 与截断摘要），`lexiang_read` 直接返回干净的正文文本（默认截断到 30000 字符并附 `length` / `truncated`）。

## 能力

| 工具 | 说明 |
|---|---|
| `lexiang_search` | 语义检索（默认，直接返回切片）或实体搜索；`popup=true` 弹出结果卡片 |
| `lexiang_read` | 读页面/附件正文；`popup=true` 弹出正文窗口 |
| `lexiang_list` | 列出目录下条目 |
| `lexiang_create_page` | 创建页面并写 Markdown（长文自动分段，规避平台结构不稳定报错） |
| `lexiang_update_page` | 更新正文（整体替换 / 精确替换追加） |
| `lexiang_upload_file` | 本地文件上传（apply → COS PUT → commit 三步） |
| `lexiang_status` | 诊断连接、环境变量与 UI 通道状态 |
| `lexiang_popup` | 弹出自带 UI 窗口展示状态、说明或卡片；**不需要乐享凭据** |
| `lexiang_ui` | 打开站内控制台或独立浏览器弹窗 |

## 自带 UI（v1.1.0）

两条通道，自动降级，零第三方运行时依赖：

1. **独立浏览器弹窗**：生成自包含 HTML（内联 CSS/JS，不联网），写到系统临时目录后用默认浏览器打开。即使宿主没有 Web 服务也能用。支持 Esc 关闭、点击遮罩关闭、复制 JSON。
2. **dsh 站内控制台**：宿主提供 `webServer` 服务时，通过 `ctx.inject(['webServer'])` 挂载 `/api/dsh-lexiang/ui`，可在 dsh 界面里直接检索；检索走本地 API，凭据只留在服务端。

站内路由：

| 路由 | 用途 |
|---|---|
| `GET /api/dsh-lexiang/ui` | 控制台页面 |
| `GET /api/dsh-lexiang/status` | 实时在线连接状态（whoami 探测）与同步诊断（脱敏） |
| `GET /api/dsh-lexiang/popup?q=` | 带关键词的弹窗页 |
| `GET /api/dsh-lexiang/search?q=` | 语义检索，返回卡片化结果 |
| `POST /api/dsh-lexiang/sync-token` | 手动从本机 WorkBuddy 同步最新令牌（仅本机同源）
| `GET /api/dsh-lexiang/preview?id=` | 本机只读预览页面或 `.md` 附件正文 |
| `GET /api/dsh-lexiang/manifest` | 路由清单 |

调用示例：

```
用弹窗展示乐享连接状态
搜索知识库里关于 24 镜分镜图 的内容，并弹出结果窗口
把这句话用卡片弹窗显示：服务器将在 10 分钟后重启
```

## 前置条件

- Node.js `^22.19.0 || >=24.0.0`
- dsh 本体（已安装并可运行 `dsh plugin ...`）
- 乐享 MCP 令牌：打开 <https://lexiangla.com/mcp> 获取 `LEXIANG_TOKEN`（`lxmcp_` 开头）和 `COMPANY_FROM`

## 配置

在启动 dsh **之前**设置环境变量：

```bash
# Linux / macOS
export LEXIANG_TOKEN="lxmcp_xxxxxxxx"
export COMPANY_FROM="your_company"
```

```powershell
# Windows PowerShell
$env:LEXIANG_TOKEN="lxmcp_xxxxxxxx"
$env:COMPANY_FROM="your_company"
```

可选变量：

| 变量 | 默认 | 说明 |
|---|---|---|
| `LEXIANG_MCP_URL` | `https://mcp.lexiang-app.com/mcp` | 自定义 MCP 端点 |
| `LEXIANG_TIMEOUT_MS` | `30000` | 单次请求超时 |

> 401 时若本机装有 WorkBuddy 乐享连接器会自动换新重试；否则可在 <https://lexiangla.com/mcp> 点「续期」，或更新 DSH 凭据 / 环境变量中的 token。

## 安装

仓库结构：插件本体在 `dsh-lexiang/` 目录下，仓库根目录的 `package.json` 只用于列表收录校验。

```bash
# 从本地目录安装到 web profile
dsh plugin --profile web add /绝对路径/dsh-lexiang

# 验证已写入配置树
dsh --profile web --dump-config | grep dsh-lexiang
```

安装后**重启 dsh 服务**（刷新浏览器不会加载新插件）。

桌面端请用「设置 → 插件」管理器安装，`profile "desktop"` 不接受命令行写入。

## 使用

重启后在会话里直接让模型调用，例如：

- 「搜索知识库里关于 ServerMon 部署的内容，并弹窗展示」
- 「读取这个页面：https://lexiangla.com/pages/xxxx」
- 「在知识库 `<parent_id>` 下创建一页，标题《测试》，内容是……」
- 「检查乐享连接状态并用弹窗显示」

## 自测

不需要真实 token，验证 MCP 协议链路与 UI 渲染：

```bash
cd dsh-lexiang && node selftest.mjs
```

预期输出 `17 passed, 0 failed`。

## 实现说明

- 乐享走 MCP 协议（streamable-http / JSON-RPC 2.0），插件内置轻量客户端，零第三方运行时依赖
- 同时兼容 JSON 与 SSE 两种响应体
- 工具调用经 `call_tool` 代理到乐享业务工具（`search_kb_embedding_search` / `entry_describe_ai_parse_content` / `block_update_page` 等）
- UI 层全部内联 HTML/CSS/JS，所有动态文本做 HTML 转义，JSON 数据块做 `<` `>` `&` 转义防止脚本注入
- `webServer` 是可选注入：无 Web 服务的 composition 中插件照样加载，弹窗自动走独立浏览器通道
- 输出自动截断，避免长文档撑爆模型上下文
- 所有错误返回 `{ok:false, error, code}` 结构化对象，模型能自行判断和提示

## 许可

MIT

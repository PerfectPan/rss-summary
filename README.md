# rss-summary

[![CI](https://github.com/PerfectPan/rss-summary/actions/workflows/ci.yml/badge.svg)](https://github.com/PerfectPan/rss-summary/actions/workflows/ci.yml)

本地 TypeScript 定时信息简报 CLI、便携 Agent skills 与 Rivus 插件，包含四类产品：

- **我的订阅（`digest` / `morning-feed-digest`）**：合并 GitHub Home 与 `feeds.json` 个人博客。区分仓库（保留 stars/语言等确定性事实）、PR 与文章；Rivus 定时任务先由 AI 二次精选并按需研究原文/视频，再只为入选的 PR/文章生成有来源依据的中文摘要（长度与校验规则见 [Rivus 插件文档](docs/development/rivus-plugin.md)）。空选不推送，渲染失败只记内部错误。
- **行业前沿（`industry` / `daily-industry-brief`）**：只跟踪 `industry-feeds.json` 中的官方 RSS/Atom 与已验证列表页；论文只进入研究队列，不直接推送未研究标题。
- **Daily AI Digest（`daily-ai-digest`）**：覆盖运行前 24 小时，合并官方 RSS/官网（排除论文源）与订阅 X 账号（默认名单见[仓库配置参考](https://github.com/PerfectPan/rss-summary/blob/main/docs/reference/configuration.md)的 `DAILY_AI_X_HANDLES`），不调用宽泛新闻搜索。Agent 筛选归纳至六个栏目，代码校验结构与证据引用，不设固定条数；每条展示一个主来源链接，X 内容标为“Grok 整理”。
- **午/晚间新闻（`noon-news-brief` / `evening-news-brief`）**：按 `news-topics.json` 主题广搜（支持两阶段 `collect`/`render` 编辑校验），默认使用已登录的 Grok CLI 原生 X 搜索；显式设置 `NEWS_SEARCH_MODE=doubao|hybrid|combined` 仍有效，Grok 失败不会自动切换付费源。详见 [搜索预算](docs/reference/news-search-budget.md)、[Grok X 搜索](docs/reference/grok-x-search.md) 与 [豆包/GLM 混合搜索](docs/reference/glm-search.md)。

CLI 可挂 webhook，也可通过 `rss-summary/rivus-schedules`（推荐，Rivus v2 原生调度）或 `rss-summary/rivus-plugin` 接入 Rivus；每个 Automation 同时输出 Markdown 兼容视图与渠道无关的展示 IR。

## 示例输出

**我的订阅**（`rss-summary digest`）

```markdown
# 我的订阅 · 2026-08-09

12 条更新 · GitHub Home + 个人博客 · 2026-08-08 +08:00

**重点摘要**

**[owner/useful-tool](https://github.com/owner/useful-tool)**

⭐ 12.3k · TypeScript

面向 Agent 的开发工具仓库。
来源：followee-a

**[owner/useful-tool #42 · Add resumable runs](https://github.com/owner/useful-tool/pull/42)**

为长任务增加可恢复检查点；进程中断后可从最近状态继续，而不是重新执行。
来源：contributor-b

**[A useful post](https://example.com/post)**

文章梳理新的运行时能力，并解释升级对现有 TypeScript 工作流的影响。
来源：Example Blog
```

**行业前沿**（`rss-summary industry`）

```markdown
# 行业前沿 · 2026-08-09

6 条动态 · 2026-08-09 +08:00

**值得展开**

**[New agent release](https://example.com/release)**

新增可靠工具调用与可审计执行产物。
来源：Vendor Changelog

**动态速览**

- Vendor Blog 发布了「API update」。[查看原文](https://example.com/update)
```

## Quick Start

```bash
pnpm install --frozen-lockfile && pnpm build
pnpm link --global
rss-summary github-home login            # 浏览器登录 GitHub 后回车，会话存到 .state/
GITHUB_USERNAME=<your-username> FEED_DAY="$(TZ=Asia/Shanghai date +%F)" \
  rss-summary digest --dry-run           # 打印今日早报到终端
```

## Setup

CLI 只读取进程环境变量，不自动加载 `.env`。最小运行示例（完整环境变量与默认值见[仓库配置参考](https://github.com/PerfectPan/rss-summary/blob/main/docs/reference/configuration.md)）：

```sh
# 按需写入本地 .env（不入 git）；核心默认值：FEED_TIMEZONE_OFFSET=+08:00，FEED_WINDOW_HOURS=36
GITHUB_FEED_SOURCE=home
GITHUB_USERNAME=<your-username>
# 可选：GH_FEED_TOKEN= / NOTIFY_WEBHOOK_URL=
node --env-file=.env ./dist/app/cli/main.js digest --dry-run
```

- **GitHub Home**：登录态存入 `.state/github-home-storage.json`（不入 git），默认使用本机 Chrome；无 Chrome 时执行 `pnpm exec playwright install chromium` 并取消 `GITHUB_HOME_BROWSER_CHANNEL`。
- **可选 Token**：细粒度 `GH_FEED_TOKEN`（最小权限 `Events: Read-only`）用于 API 补全 PR 详情或 `GITHUB_FEED_SOURCE=events` 回退。
- **RSS 订阅源**：维护在 `feeds.json`，用 `rss-summary feeds ...` 修改并通过 PR 提交。
- **视频研究依赖（可选）**：Rivus `research-article` 遇到 YouTube/MP4/WebM 链接时调用 [Summarize](https://github.com/steipete/summarize)（已验证 `0.25.1`）提取字幕/转写音频并看图。调度机需安装 `npm install -g @steipete/summarize@0.25.1`、`brew install yt-dlp ffmpeg whisper-cpp`、下载 `ggml-base.bin` 至 `~/.summarize/cache/whisper-cpp/models/`，并具备可用的看图后端；参数与限制见[仓库配置参考](https://github.com/PerfectPan/rss-summary/blob/main/docs/reference/configuration.md)与 [Rivus 插件文档](docs/development/rivus-plugin.md)。

## Commands

```bash
# 我的订阅
GITHUB_USERNAME=<your-username> FEED_DAY="$(TZ=Asia/Shanghai date +%F)" \
  rss-summary digest --only-new

# 行业前沿（加 --json 输出含论文队列的候选 JSON）
rss-summary industry --day "$(TZ=Asia/Shanghai date +%F)" --only-new --dry-run
rss-summary industry --json --day "$(TZ=Asia/Shanghai date +%F)" --only-new --dry-run

# 管理个人 RSS 源（另有 remove / delete / test）
rss-summary feeds add --url "https://github.blog/feed" --name "GitHub Blog" --tags "github,ai"
rss-summary feeds list

# 手动调研与检查 CLI 运行审计产物
rss-summary research search --query "TypeScript release" --domains devblogs.microsoft.com
rss-summary runs list
rss-summary runs failures
rss-summary runs show <run-label>
```

查看子命令用法：`rss-summary --help`（或 `feeds help` / `research help` / `github-home --help` / `runs --help`）。深度研究流水线使用 `--json --only-new --dry-run` 配合 [prompts/feed-research.md](https://github.com/PerfectPan/rss-summary/blob/main/prompts/feed-research.md) 或 [skills/feed-research-digest](https://github.com/PerfectPan/rss-summary/blob/main/skills/feed-research-digest/SKILL.md)。

## Scheduling & Rivus

```cron
0 9 * * * cd /path/to/rss-summary && FEED_DAY="$(TZ=Asia/Shanghai date +\%F)" \
  GITHUB_FEED_SOURCE=home GITHUB_USERNAME=<your-username> RSS_FEEDS_FILE=feeds.json \
  rss-summary digest --only-new >> /tmp/feed-digest.log 2>&1
```

Home feed 可见性取决于 `.state/github-home-storage.json` 对应的 GitHub 账号，与机器身份无关。Rivus 集成的安装、绑定、环境变量与验证步骤见 [docs/development/rivus-plugin.md](docs/development/rivus-plugin.md)。

`industry-feeds.json` 缺省类型为 RSS/Atom，`type: "page"` 仅用于已验证的官方列表页（规则与站点列表见 [Official Web Page Sources RFC](https://github.com/PerfectPan/rss-summary/blob/main/docs/plans/rfc-official-web-page-sources.md)）；未设覆盖变量时读取包内注册表，显式覆盖路径不存在会直接报错。

## Architecture & Development

模块化 DDD 结构：`kernel` + 四个业务模块 `acquisition` / `reading` / `editorial` / `delivery` + `integrations`（外部服务防腐层）+ `app`（组装五个产品，唯一运行 [Effect](https://effect.website) 的层）。详见[架构文档](https://github.com/PerfectPan/rss-summary/blob/main/docs/architecture/architecture.md)、[术语表](https://github.com/PerfectPan/rss-summary/blob/main/CONTEXT.md)与[技术决策](https://github.com/PerfectPan/rss-summary/blob/main/docs/architecture/technology-decisions.md)。

`main` 受保护，功能分支开发并提交 PR（等待 `Verify` + `Coverage` 通过）；本地校验命令与贡献流程见 [AGENTS.md](https://github.com/PerfectPan/rss-summary/blob/main/AGENTS.md#verification) 与 [CONTRIBUTING.md](https://github.com/PerfectPan/rss-summary/blob/main/CONTRIBUTING.md)。便携 Agent skills 位于 [skills/](https://github.com/PerfectPan/rss-summary/tree/main/skills)：`$github-feed-digest`、`$feed-research-digest`、`$rss-feed-management`。

## License

[GNU General Public License v3.0 only](LICENSE)（`GPL-3.0-only`）。`package.json` 的 `private: true` 仅防止误发布到 npm，不影响公开仓库许可证。`.state/`、`.env`、token 等本地机密不入 git。

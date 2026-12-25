# Grok 原生 X 搜索

午间、晚间新闻在未设置 `NEWS_SEARCH_MODE` 时默认使用已登录的 Grok CLI（显式 `doubao`、`hybrid`、`combined` 仍有效）。Grok 失败不会自动切换其他付费来源；DeepSeek 自动并行补查与显式故障回退规则见 [搜索预算](news-search-budget.md) 与[仓库配置参考](https://github.com/PerfectPan/rss-summary/blob/main/docs/reference/configuration.md)。

Daily AI 使用官方 RSS/官网与订阅 X 账号，**不调用宽泛新闻搜索**。`DAILY_AI_X_HANDLES` 默认名单见[仓库配置参考](https://github.com/PerfectPan/rss-summary/blob/main/docs/reference/configuration.md)，接受逗号分隔 handle（可带 `@`），显式空字符串关闭 X。账号采集固定使用 Grok，不受 `NEWS_SEARCH_MODE`、`NEWS_GROK_MAX_QUERIES` 或新闻主题影响，也不修改 `feeds.json`。

## 账号订阅与多账号会话

`src/acquisition/application/use-cases/collect-x-posts.ts` 接收账号列表与精确 `[since, until)` 窗口，返回帖子和逐账号审计，可复用于其他产品；`src/integrations/grok/cli.ts` 统一处理 CLI 调用、原生工具回执及链接/作者/时间校验。

- **查询与筛选**：单账号使用 `from:<handle>`，本地拒绝其他作者。保留原创、带评论引用帖、自回复线程与有实质内容的回复，仅提示排除纯转推（不加 `-filter:replies`），由编辑阶段筛掉闲聊。
- **单会话顺序采集**：多账号先按单账号缓存键命中本地缓存并逐账号扣减预算（每个未命中账号占 1 次配额），再将未命中账号合并进**一次** Grok CLI 会话，按顺序为每个账号独立执行一次 `from:<handle>` 的 `x_keyword_search`（禁止 `OR` 合并），仅正文缺失时补一次 `x_thread_fetch`。
- **调用与超时上限**：单次新闻或单账号限 `--max-turns 2` 与 2 次原生调用；多账号会话原生调用硬限为 `handles.length * 2`（超限立即终止进程记 `grok_call_limit`），`--max-turns` 缩放为 `clamp(handles.length * 2 + 2, 4, 40)`。`NEWS_GROK_TIMEOUT_MS` 默认 `120000` ms（显式设置范围 `1000..180000`；多账号未显式设置时按账号数放宽至最高 `300000` ms，详见[仓库配置参考](https://github.com/PerfectPan/rss-summary/blob/main/docs/reference/configuration.md)）。事件到达时后端可能已开始执行，因此不是严格计费上限。
- **审计与容错**：`X_ACCOUNT_POSTS_PER_FETCH` 默认 `10`（范围 `1..50`，与 `x_keyword_search` 10 条上限对齐，详见[仓库配置参考](https://github.com/PerfectPan/rss-summary/blob/main/docs/reference/configuration.md)）。`sourceAudit.xAccounts` 记录账号状态、接收数、`limitReached`（达 `min(count, 10)` 为 `true`）、错误码、Grok 用量与缓存来源；多账号整次 CLI 用量记在 `sourceAudit.xSession`。单账号失败/缺失/格式错误（`grok_account_failed` / `grok_account_missing` / `grok_account_invalid`）不写缓存，不阻塞其他账号与官方源。
- **预算与缓存**：账号与新闻共用 `NEWS_GROK_*` 和 `NEWS_SEARCH_STATE_FILE`（默认额度与跨模式混用规则见 [搜索预算](news-search-budget.md)）。账号缓存键将 `since` 向下、`until` 向上取整至整点，读取后仍按精确 `[since, until)` 过滤；新闻与账号缓存互不替代。
- **查询语言**：操作指令为英文；新闻主题沿用 `news-topics.json` 的 `queries[].text` 原文（不替换成 `glm.query`，不加 `lang:en`）；账号采集仅限定作者与时间；最终标题和摘要要求中文。

## 准备与试用

1. 在运行 rss-summary / Rivus Host 的同一系统用户下安装并登录 Grok CLI，确认 `grok --version` / `grok --help`。实现通过 `--disallowed-tools` 显式禁用其余 26 个客户端内置工具（shell、文件读写、`web_search`、`web_fetch` 等），仅保留原生 `x_search`；同时要求支持 `--single`、`--no-subagents`、`--no-plan`、`--reasoning-effort low`、`--max-turns`、`--permission-mode dontAsk`。
2. 在 Host 进程环境配置最小试跑变量并重载 Host（不自动读取 `.env`；未设 `NEWS_SEARCH_DAILY_LIMIT` / `NEWS_SEARCH_MONTHLY_LIMIT` 时默认 `12` / `360`，其余选项见 [搜索预算](news-search-budget.md#configuration) 与[仓库配置参考](https://github.com/PerfectPan/rss-summary/blob/main/docs/reference/configuration.md)）：

   ```sh
   NEWS_SEARCH_MODE=grok
   NEWS_GROK_MAX_QUERIES=1
   NEWS_SEARCH_FALLBACK=
   NEWS_SEARCH_SUPPLEMENT=
   NEWS_SEARCH_STATE_FILE=/persistent/private/news-search.json
   ```

3. **试跑新闻**：调用 `rss-summary/generate-news-brief`（传带时区 `occurrence` 与 `edition: "noon"|"evening"`）。按上述试跑配置，未命中缓存时消耗 1 次 Grok 预算并写缓存（命中新鲜缓存为 0 次；提高 `NEWS_GROK_MAX_QUERIES` 可消耗多次；若未显式清空 `NEWS_SEARCH_SUPPLEMENT` 且环境存在非空 `DEEPSEEK_API_KEY`，还会自动并行补查并扣减 DeepSeek 独立账本 `DEEPSEEK_SEARCH_STATE_FILE`）。检查 `audit.queries` 中的 `provider`、`mergedSources`、`providerFallback`、`grok.nativeTools`、`searchUsage` 以及顶层 `warnings`，按来源区分 Grok 与 DeepSeek 两本账（试跑不发消息、不写业务 seen 状态）。
4. **试跑 Daily AI**：调用 `rss-summary/generate-daily-ai-digest` 的 `phase: "collect"` 检查 `sourceAudit.xAccounts` 与 `x:` 证据，再用同一 `occurrence` 调 `phase: "render"`（仅在同一执行器进程内复用最多 8 份内存快照，且 `render` 成功后即清除；进程重启、快照被淘汰或成功后再调 `render` 会重新采集并可能消耗共享额度，磁盘文件仅作诊断，见 [Rivus 插件文档](../development/rivus-plugin.md)）。

## 校验规则与限制

- **沙箱与回执**：每次调用在临时空目录运行，沿用上述禁用工具与无子 Agent 配置，使用 CLI 自身登录态，不持久化思考流、原始流或 stderr。流中必须出现后端 `XSearch` 调用及匹配的已完成 `x_keyword_search` / `x_semantic_search` / `x_thread_fetch` 回执并正常结束，正文声称“已搜索”不算证据。
- **链接与时间校验**：链接必须是 X/Twitter 具体 status，作者非空；含显式 `@handle` 时须与链接 handle 一致，`allowedHandle` 严格校验链接 handle。按帖子 ID 去重，由 Snowflake ID 推导发布时间并核对模型返回时间，按本地时区与窗口过滤（ID 时间一致不证明帖子存在或正文准确）。
- **来源标注**：标题和摘要由 Grok 整理，**不代表已独立核验原文**。新闻简报标为“X（Grok 整理）”，Daily AI 分级为 `unverified`（内联徽标 `[↗ X @handle]`）。新闻主题仅支持 `sourcePolicy: "news"`，不满足 `official` / `authoritative`。
- **错误与用量字段**：`grok.rejectedResults` 记录校验剔除数，`nativeCallCount` / `elapsedMs` 记录观测到的调用数与耗时（异常退出也保留）。错误码区分 `grok_timeout`、`grok_call_limit`、`grok_output_limit`、`grok_not_found`、`grok_cli_failed`。`costUsd` 与 token 来自 CLI 结束事件，缺失不猜测；缓存命中通过 `searchUsage.source=cache` 区分。抓取不保证完整时间线、完整线程或媒体，故障不自动重试。

回退新闻来源将 `NEWS_SEARCH_MODE` 改回 `doubao` / `hybrid` / `combined` 并重载 Host；关闭 Daily AI 的 X 采集另设 `DAILY_AI_X_HANDLES=`。

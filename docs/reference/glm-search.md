# 豆包与 GLM 混合搜索

显式设置 `NEWS_SEARCH_MODE=doubao`、`hybrid` 或 `combined` 启用本文路径（默认模式见 [Grok X 搜索](grok-x-search.md)，预算与缓存见 [搜索预算](news-search-budget.md)）。套餐 Key 通过 `GLM_CODING_API_KEY` 注入，不读取私有配置、不启动反代、不切换普通付费 API，使用范围遵循[服务方 FAQ](https://docs.bigmodel.cn/cn/coding-plan/faq)。

## 模式与预算

- `doubao`：仅调用豆包（默认不发送官方认证过滤，允许媒体报道进入核验）。
- `hybrid`：豆包没有合格结果或提供方失败时，由 GLM 补查。
- `combined`：两家都查，经同一套核验、去重、排序与栏目限额，用于评估互补覆盖。

默认 `sourcePolicy=news` 不向 GLM 发送域名限制，也不按官网白名单丢弃媒体报道；`glm.sourceQueries` 用于组织单实体短查询与给已知一手来源加分。显式配置 `official` / `authoritative` 的自定义主题仍保留定向限制。

每窗口 GLM 搜索与原文读取上限由 `NEWS_GLM_MAX_SEARCHES` / `NEWS_GLM_MAX_READS` 控制（均默认 `14`，范围 `1..64`；完整变量见[仓库配置参考](https://github.com/PerfectPan/rss-summary/blob/main/docs/reference/configuration.md)）。各主题预先分配份额并按名次交错进入 Reader，余数份额与官网顺序按本地日期午/晚轮次轮换，预留未用完的份额不被前面查询占走。预算内计划采样不等于故障；仅当主题无预算、搜索/Reader 失败或候选因读取预算未核验时提示覆盖不完整。豆包返回 `10406` 后同窗口停止请求豆包（429 保留有界重试）；GLM 不自动重试，原文读写结果在窗口内缓存。

## 核验与状态

- **链接与来源**：不按首页、feed/category/tag 路径或端口预筛新闻候选，进入原文读取后按内容与时间核验；非公开地址、非 HTTP(S) 和带凭据 URL 由网络安全校验拒绝。已知参考来源记 `configured-domain`，其他网站记 `article-read`（未评级，不冒充官方认证）。搜索结果与网页内容均视为不可信外部输入。
- **时间精度**：GLM 常规用 `oneWeek`（支持最多 72 小时补采），回放一周前才用 `noLimit`；按 `.cn` / 其他选用 `cn` / `us` 区域。`article:published_time` / `datePublished` 为发布时间证据，修改时间不替代发布时间，缺失或冲突不以抓取时间填充。仅日期值不补造零点，未知时区按 UTC+14 至 UTC-12 保守包围，整个区间落入窗口才入选，显示标为“仅日期”。
- **文本匹配与状态**：支持有限事件词形变化，文体排除词仅检查标题（避免正文提及 migration guide 误杀发布稿）。`sourceStatus` 区分 `healthy`、`recovered`、`partial`、`unavailable`；常规淘汰留在 `audit.queries`，整体失败保留异常语义而不伪装为空新闻。

## 补采与调研命令

Tool 支持显式传入 `since`（至 `occurrence` 最多 72 小时）和 `reportedUrls`（最多 1000 条已投递链接）；豆包窗口随 `since` 扩大，规范化 URL 排除已报告条目，调用方应在投递成功后自行维护 `reportedUrls`：

```json
{
  "edition": "evening",
  "occurrence": "2026-09-29T18:00:00+08:00",
  "since": "2026-09-27T18:00:00+08:00",
  "reportedUrls": ["https://example.com/already-delivered"]
}
```

```sh
rss-summary research search --query "TypeScript release" --domains devblogs.microsoft.com
rss-summary research read --url https://devblogs.microsoft.com/typescript/announcing-typescript-6-0/
```

上述调研命令仅输出材料，不投递、不更新已读。`RSS_ARTICLE_GLM_FALLBACK=true` 控制订阅文章 Tool 在 `auto` 模式浏览器与 HTTP 均失败后回退 GLM Reader。历史背景见 [初始效果评审](./glm-search-review.md) 与 [最佳实践调研](./news-search-best-practices.md)。

import { existsSync, readFileSync } from "node:fs";

import { describe, expect, it } from "vite-plus/test";

describe("research contract documentation", () => {
  it("keeps the reusable model prompt separate from the Codex skill wrapper", () => {
    const promptUrl = new URL("../../prompts/feed-research.md", import.meta.url);
    expect(existsSync(promptUrl)).toBe(true);

    const skill = readFileSync(new URL("../../skills/feed-research-digest/SKILL.md", import.meta.url), "utf8");
    const prompt = readFileSync(promptUrl, "utf8");

    expect(skill).toContain("prompts/feed-research.md");
    expect(skill).toContain("rss-summary industry --json --only-new --dry-run");
    expect(skill).toContain("arxiv.org/abs/<id>");
    expect(skill).toContain(".state/industry-state.json");
    expect(prompt).toContain("CANDIDATES_JSON");
    expect(prompt).toContain("state.researched");
    expect(prompt).toContain("代码质量判断");
    expect(prompt).toContain("top-level tree");
    expect(prompt).toContain("`我的订阅`");
    expect(prompt).toContain("`行业前沿`");
    expect(prompt).toContain("## 输入");
    expect(prompt).toContain("## 分层消费");
    expect(prompt).toContain("audit.sources");
    expect(prompt).toContain("候选队列最多 8 篇");
    expect(prompt).toContain("最终 2–3 篇");
    expect(prompt).toContain("ar5iv.labs.arxiv.org/html/<id>");
  });
});

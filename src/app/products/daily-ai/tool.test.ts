import { describe, expect, it } from "vite-plus/test";

import { dailyAiCategories, dailyAiCategoryDefinitions, dailyAiReasonMaxLength } from "../../../editorial/index.js";
import { dailyAiAutomation } from "./automation.js";
import { dailyAiEditorialPolicy, dailyAiToolDescriptor } from "./tool.js";

describe("Daily AI editorial policy and tool contract", () => {
  it("embeds all seven category definitions, negative examples, merge guidance, and optional reason", () => {
    for (const category of dailyAiCategories) {
      expect(dailyAiEditorialPolicy).toContain(`- ${category}：${dailyAiCategoryDefinitions[category]}`);
    }
    expect(dailyAiEditorialPolicy).toContain("七大栏目准入与边界");
    expect(dailyAiEditorialPolicy).toContain("「模型发布」写作与合并要求");
    expect(dailyAiEditorialPolicy).toContain("headline 仍须以模型为主语");
    expect(dailyAiEditorialPolicy).toContain(
      "同一份 release notes 既有新模型又有客户端变更时，仍合并为一条归入「模型发布」"
    );
    expect(dailyAiEditorialPolicy).toContain(
      "「模型发布」以模型首次公开为准；第三方推理框架或平台的「已支持/适配某模型」文章，如果模型本体不是当天新发布的，归入「开发生态」"
    );
    expect(dailyAiEditorialPolicy).toContain("典型错栏与写法反例");
    expect(dailyAiEditorialPolicy).toContain(
      "仅涉及已有模型的客户端默认切换、第三方平台接入或配额调整 → 开发生态，非模型发布"
    );
    expect(dailyAiEditorialPolicy).toContain("用量/额度重置或二次重置通知 → 额度重置，非产品应用或开发生态");
    expect(dailyAiEditorialPolicy).toContain("同一份 release notes 或同一条 evidence 必须合并为一条");
    expect(dailyAiEditorialPolicy).toContain(`reason（${dailyAiReasonMaxLength} 字以内`);
  });

  it("declares optional reason and quota-reset category in tool inputSchema without changing required draft fields", () => {
    const draftSchema = (
      dailyAiToolDescriptor.inputSchema as {
        properties: {
          draft: {
            items: {
              properties: Record<string, { enum?: string[]; maxLength?: number; type?: string }>;
              required: string[];
            };
          };
        };
      }
    ).properties.draft;

    expect(draftSchema.items.required).toEqual(["category", "headline", "refs"]);
    expect(draftSchema.items.properties.category?.enum).toEqual([...dailyAiCategories]);
    expect(draftSchema.items.properties.category?.enum).toContain("额度重置");
    expect(draftSchema.items.properties.reason).toEqual({
      description: expect.stringContaining(`${dailyAiReasonMaxLength}`),
      type: "string"
    });
    expect(draftSchema.items.properties.reason?.maxLength).toBeUndefined();
  });

  it("guides concise headlines, DevOps changelog filtering, clean X attribution, and @thsottiaux reset priority", () => {
    expect(dailyAiEditorialPolicy).toContain("「主语 + 做了什么 + 一个关键数字或影响」");
    expect(dailyAiEditorialPolicy).toContain("20–35 字");
    expect(dailyAiEditorialPolicy).toContain("避免用「并」「同时」堆砌次要从句");
    expect(dailyAiEditorialPolicy).toContain("纯云基础设施、WAF/网络规则或单个密钥扫描检测器等 DevOps 变更日志");
    expect(dailyAiEditorialPolicy).toContain("「@handle 称」");
    expect(dailyAiEditorialPolicy).toContain("不要在标题末尾重复标注「未独立核验」或「未经独立核验」");
    expect(dailyAiEditorialPolicy).not.toContain("X 内容经 Grok 整理，未独立核验");
    expect(dailyAiEditorialPolicy).toContain("重点关注 @thsottiaux（OpenAI Codex 负责人）关于额度/用量重置的发言");
    expect(dailyAiEditorialPolicy).toContain("归入「额度重置」");
    expect(dailyAiEditorialPolicy).toContain("该账号的节日问候、日常寒暄或与重置无关的普通短回复仍应跳过");
  });

  it("propagates the updated editorial policy and optional reason shape into the Rivus automation prompt", () => {
    const prompt = dailyAiAutomation("rss-digest").createInput({ occurrence: "2026-12-22T01:10:00.000Z" }).text;
    expect(prompt).toContain("Array<{category, headline, refs, reason?}>");
    expect(prompt).toContain(dailyAiEditorialPolicy);
  });
});

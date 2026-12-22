import { describe, expect, it } from "vite-plus/test";

import { dailyAiCategories, dailyAiCategoryDefinitions, dailyAiReasonMaxLength } from "../../../editorial/index.js";
import { dailyAiAutomation } from "./automation.js";
import { dailyAiEditorialPolicy, dailyAiToolDescriptor } from "./tool.js";

describe("Daily AI editorial policy and tool contract", () => {
  it("embeds all six category definitions, negative examples, merge guidance, and optional reason", () => {
    for (const category of dailyAiCategories) {
      expect(dailyAiEditorialPolicy).toContain(`- ${category}：${dailyAiCategoryDefinitions[category]}`);
    }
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
    expect(dailyAiEditorialPolicy).toContain("同一份 release notes 或同一条 evidence 必须合并为一条");
    expect(dailyAiEditorialPolicy).toContain(`reason（${dailyAiReasonMaxLength} 字以内`);
  });

  it("declares optional reason in tool inputSchema without changing required draft fields", () => {
    const draftSchema = (
      dailyAiToolDescriptor.inputSchema as {
        properties: {
          draft: {
            items: {
              properties: Record<string, { maxLength?: number; type?: string }>;
              required: string[];
            };
          };
        };
      }
    ).properties.draft;

    expect(draftSchema.items.required).toEqual(["category", "headline", "refs"]);
    expect(draftSchema.items.properties.reason).toEqual({
      description: expect.stringContaining(`${dailyAiReasonMaxLength}`),
      type: "string"
    });
    expect(draftSchema.items.properties.reason?.maxLength).toBeUndefined();
  });

  it("propagates the updated editorial policy and optional reason shape into the Rivus automation prompt", () => {
    const prompt = dailyAiAutomation("rss-digest").createInput({ occurrence: "2026-12-22T01:10:00.000Z" }).text;
    expect(prompt).toContain("Array<{category, headline, refs, reason?}>");
    expect(prompt).toContain(dailyAiEditorialPolicy);
  });
});

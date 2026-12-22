import { describe, expect, it } from "vite-plus/test";

import { dailyAiCategories, dailyAiCategoryDefinitions, dailyAiReasonMaxLength } from "../../../editorial/index.js";
import { dailyAiAutomation } from "./automation.js";
import { dailyAiEditorialPolicy, dailyAiToolDescriptor } from "./tool.js";

describe("Daily AI editorial policy and tool contract", () => {
  it("embeds all six category definitions, negative examples, merge guidance, and optional reason", () => {
    for (const category of dailyAiCategories) {
      expect(dailyAiEditorialPolicy).toContain(`- ${category}：${dailyAiCategoryDefinitions[category]}`);
    }
    expect(dailyAiEditorialPolicy).toContain("典型错栏反例");
    expect(dailyAiEditorialPolicy).toContain("切换默认模型");
    expect(dailyAiEditorialPolicy).toContain("第三方开发平台接入已有模型或开放私有预览");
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

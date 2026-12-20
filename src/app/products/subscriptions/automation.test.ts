import { describe, expect, it } from "vite-plus/test";

import { prepareSubscriptionArguments } from "./automation.js";

describe("subscription draft repair before schema validation", () => {
  const context = { occurrence: "2026-12-09T09:00:00+08:00" };

  it("keeps whole sentences, closing quotes and supplementary characters within the budget", () => {
    const first = "开发者发布了新版本。";
    const second = "团队说明“这项改动已经完成。”";
    const prefix = first + second;
    const exact = "🧪".repeat(359) + "。";
    const value = {
      phase: "render",
      draft: [
        { ref: "a", summary: prefix + "版本为 2.1，" + "长".repeat(360) + "。" },
        { ref: "b", summary: exact + "超出。" },
        { ref: "c", summary: exact }
      ]
    };
    const input = structuredClone(value);
    const prepared = prepareSubscriptionArguments(input, context);
    expect(prepared).toMatchObject({
      draft: [
        { ref: "a", summary: prefix },
        { ref: "b", summary: exact },
        { ref: "c", summary: exact }
      ]
    });
    expect(input).toEqual(value);
    expect(prepareSubscriptionArguments(prepared, context)).toEqual(prepared);
  });

  it("leaves unsplittable input for schema rejection instead of cutting mid-sentence", () => {
    for (const summary of ["字".repeat(361), "版本号 2.1；一个长句\n" + "甲".repeat(360) + "。"]) {
      const draft = [{ ref: "a", summary }];
      expect(prepareSubscriptionArguments({ phase: "render", draft }, context)).toMatchObject({ draft });
    }
  });

  it("passes malformed inputs and non-render drafts through for schema validation", () => {
    expect(prepareSubscriptionArguments(null, context)).toBeNull();
    expect(prepareSubscriptionArguments([], context)).toEqual([]);
    const malformedDraft = [null, { ref: "a", summary: 123 }];
    expect(prepareSubscriptionArguments({ phase: "render", draft: malformedDraft }, context)).toMatchObject({
      draft: malformedDraft
    });
    const overlong = [{ ref: "a", summary: "首句。" + "长".repeat(360) + "。" }];
    expect(prepareSubscriptionArguments({ phase: "select", draft: overlong }, context)).toMatchObject({
      draft: overlong
    });
  });
});

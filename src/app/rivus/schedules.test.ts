import { describe, expect, it } from "vite-plus/test";

import { createRssSummarySchedules, jobs, renderRssPresentationToFeishuCard } from "./schedules.js";

describe("rss-summary/rivus-schedules", () => {
  it("exports five native Rivus v2 ScheduleJob definitions with OpenAI-safe tool names", () => {
    expect(jobs.map((job) => job.id)).toEqual([
      "morning-feed-digest",
      "daily-ai-digest",
      "noon-news-brief",
      "evening-news-brief",
      "daily-industry-brief"
    ]);
    for (const job of jobs) {
      expect(job.run.type).toBe("pi_job");
      for (const tool of job.run.tools ?? []) {
        expect(tool.name).toMatch(/^[a-zA-Z0-9_-]+$/u);
        expect(tool.jsonSchema).toBeDefined();
      }
      const prompt = job.createInput({ occurrence: "2026-12-09T09:00:00+08:00" }).text;
      expect(prompt).not.toContain("rss-summary/");
    }
  });

  it("reads Feishu target from env and renders Feishu Card 2.0 payloads", () => {
    const built = createRssSummarySchedules({
      env: { RIVUS_SCHEDULE_FEISHU_CHAT_ID: "oc_test_chat" }
    });
    const aiJob = built.jobs.find((job) => job.id === "daily-ai-digest");
    expect(aiJob?.delivery.type).toBe("operation");
    if (aiJob?.delivery.type === "operation") {
      expect(aiJob.delivery.target).toEqual({ chatId: "oc_test_chat" });
      expect(aiJob.delivery.operation).toBe("send_card");
      expect(aiJob.delivery.onInvalid).toBe("fallback-text");
      expect(aiJob.delivery.payloadSource.type).toBe("renderer");
      if (aiJob.delivery.payloadSource.type === "renderer") {
        const rendered = aiJob.delivery.payloadSource.render({
          occurrence: "2026-12-09T09:10:00+08:00",
          text: "# Daily AI Digest\n2026-12-09\n\n## 模型发布\n- **Example release** [OpenAI](https://example.com/release)\n"
        }) as {
          card: {
            schema: string;
            body: {
              padding: string;
              vertical_spacing: string;
              elements: Array<{ tag: string; content?: string; text_size?: string }>;
            };
            header: { template: string; padding: string; title: { content: string } };
          };
        };
        expect(rendered.card.schema).toBe("2.0");
        expect(rendered.card.header.template).toBe("blue");
        expect(rendered.card.header.padding).toBe("12px 14px 12px 14px");
        expect(rendered.card.body.padding).toBe("14px 14px 14px 14px");
        expect(rendered.card.body.vertical_spacing).toBe("small");
        expect(rendered.card.header.title.content).toBe("Daily AI Digest");
        expect(
          rendered.card.body.elements.some((el) => el.text_size === "heading" && el.content === "**模型发布**")
        ).toBe(true);
        expect(
          rendered.card.body.elements.some((el) => el.content?.includes("[OpenAI ↗](https://example.com/release)"))
        ).toBe(true);
      }
    }
  });

  it("supports router delivery for non-Feishu channels and RIVUS_SCHEDULE_TARGET_JSON", () => {
    const built = createRssSummarySchedules({
      env: {
        RIVUS_SCHEDULE_CHANNEL_ID: "wechat",
        RIVUS_SCHEDULE_TARGET_JSON: JSON.stringify({ userId: "wx_1" })
      }
    });
    expect(built.jobs[0]?.delivery).toEqual({
      type: "router",
      channelId: "wechat",
      target: { userId: "wx_1" }
    });
  });

  it("instructs noon and evening news schedules to suppress empty briefs and renders clean empty cards", () => {
    const built = createRssSummarySchedules({
      env: { RIVUS_SCHEDULE_FEISHU_CHAT_ID: "oc_test_chat" }
    });
    for (const id of ["noon-news-brief", "evening-news-brief"]) {
      const job = built.jobs.find((entry) => entry.id === id);
      expect(job?.suppressPrefix).toBe("RIVUS_AUTOMATION_SUPPRESSED:");
      const prompt = job?.createInput({ occurrence: "2026-12-09T12:30:00+08:00" }).text ?? "";
      expect(prompt).toContain("itemCount 为 0");
      expect(prompt).toContain("RIVUS_AUTOMATION_SUPPRESSED: no news updates");
    }

    const card = renderRssPresentationToFeishuCard({
      kind: "news",
      meta: ["0 条重要动态 · 00:00–12:30", "本期未发现符合条件的新资讯。"],
      footnote: "采集说明：3 组查询由 DeepSeek 补充采集",
      schemaVersion: 1,
      sections: [],
      title: "午间热点 · 2026-12-09"
    }).card as {
      body: {
        elements: Array<{ tag: string; content?: string; text?: { content?: string } }>;
      };
    };
    expect(card.body.elements[0]?.text?.content).toBe("0 条重要动态 · 00:00–12:30");
    expect(card.body.elements[1]?.tag).toBe("hr");
    expect(card.body.elements[2]).toMatchObject({
      tag: "markdown",
      content: "本期未发现符合条件的新资讯。"
    });
    expect(card.body.elements.some((el) => el.text?.content === "采集说明：3 组查询由 DeepSeek 补充采集")).toBe(true);
  });

  it("rejects empty presentations when rendering a Feishu Card 2.0", () => {
    expect(() =>
      renderRssPresentationToFeishuCard({
        kind: "news",
        meta: [],
        schemaVersion: 1,
        sections: [],
        title: "Empty"
      })
    ).toThrow(/no renderable elements/u);
  });
});

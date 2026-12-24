import { describe, expect, it } from "vite-plus/test";

import { automationPresentationForText } from "../render/automation.js";
import { dailyAiView } from "../render/layouts/daily-ai.js";
import { renderViewMarkdown } from "../render/markdown.js";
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

  it("pins all morning phases to collect parameters without forwarding a returned day", () => {
    const job = jobs.find(({ id }) => id === "morning-feed-digest")!;
    const occurrence = "2026-12-09T09:00:00+08:00";
    const prompt = job.createInput({ occurrence }).text;
    expect(prompt).toContain("一个主题");
    expect(prompt).toContain("约 300 字符");
    expect(prompt).toContain("360 个 Unicode 码点");
    expect(prompt).toContain("不传 day");
    expect(prompt).not.toContain('"day":');
    const tool = job.run.tools!.find(({ name }) => name === "rss_summary_generate_digest")!;
    expect(tool.jsonSchema).toMatchObject({
      properties: { draft: { items: { properties: { summary: { minLength: 8, maxLength: 360 } } } } }
    });
    for (const phase of ["collect", "select", "render"]) {
      const request = { occurrence, window: "previous-calendar-day", onlyNew: true, rssOnly: false, phase };
      expect(prompt).toContain(JSON.stringify(request));
      expect(
        tool.prepareArguments!(
          {
            phase,
            occurrence: "wrong",
            day: "2026-12-08",
            onlyNew: false,
            rssOnly: true
          },
          { occurrence, scheduleId: job.id }
        )
      ).toEqual(request);
    }
  });

  it("requires a successful render only for the morning job on both delivery paths", () => {
    for (const channelId of ["feishu", "chat"]) {
      const { jobs: schedules } = createRssSummarySchedules({ channelId });
      const optedIn = schedules.filter(({ run }) => run.toolOutput);
      expect(optedIn.map(({ id }) => id)).toEqual(["morning-feed-digest"]);
      const output = optedIn[0]!.run.toolOutput!;
      expect(output.name).toBe("rss_summary_generate_digest");
      const markdown = "# 今日简报\n\n已核验的原文。\n";
      expect(output.text({ phase: "render", selectedCount: 1, markdown })).toBe(markdown);
      expect(output.text({ phase: "render", selectedCount: 0, markdown })).toMatch(/^RIVUS_AUTOMATION_SUPPRESSED:/u);
      expect(output.text({ phase: "select", selectedCount: 1, markdown })).toBeUndefined();
      expect(output.text({ markdown })).toBeUndefined();
      expect(output.text({ phase: "render", selectedCount: 1, error: "failed" })).toBeUndefined();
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

  it("round-trips a single primary Daily AI badge per item into Feishu Card 2.0 without double arrows or double escaping", () => {
    const markdown = renderViewMarkdown(
      dailyAiView({
        day: "2026-12-22",
        windowLabel: "2026-12-21 09:10–2026-12-22 09:10 +08:00",
        items: [
          {
            category: "模型发布",
            headline: "Claude Opus 5.6 与 Sonnet 5.6 发布",
            refs: ["x:1", "official:anthropic", "official:bracketed", "x:2"]
          },
          {
            category: "开发生态",
            headline: "Vendor 官方工具更新",
            refs: ["official:bracketed"]
          },
          {
            category: "开发生态",
            headline: "ClaudeDevs 分享两则开发更新",
            refs: ["x:1", "x:2"]
          }
        ],
        evidence: [
          {
            id: "official:anthropic",
            title: "Introducing Claude Opus 5.6",
            url: "https://www.anthropic.com/claude-opus-5-6-and-sonnet-5-6",
            publishedAt: "2026-12-21T12:00:00.000Z",
            excerpt: "launch",
            tier: "official",
            sourceName: "Anthropic News"
          },
          {
            id: "official:bracketed",
            title: "Official Note",
            url: "https://example.com/note",
            publishedAt: "2026-12-21T12:00:00.000Z",
            excerpt: "note",
            tier: "official",
            sourceName: "Vendor [Official]"
          },
          {
            id: "x:1",
            title: "Post 1",
            url: "https://x.com/claudedevs/status/1",
            publishedAt: "2026-12-21T20:00:00.000Z",
            excerpt: "p1",
            tier: "unverified",
            sourceName: "@claudedevs · X（Grok 整理）"
          },
          {
            id: "x:2",
            title: "Post 2",
            url: "https://x.com/claudedevs/status/2",
            publishedAt: "2026-12-21T21:00:00.000Z",
            excerpt: "p2",
            tier: "unverified",
            sourceName: "@claudedevs · X（Grok 整理）"
          }
        ],
        warnings: []
      })
    );

    const presentation = automationPresentationForText(markdown, "daily-ai");
    expect(presentation.sections[0]?.items[0]?.sources).toEqual([
      { label: "Anthropic News", url: "https://www.anthropic.com/claude-opus-5-6-and-sonnet-5-6" }
    ]);
    expect(presentation.sections[1]?.items[0]?.sources).toEqual([
      { label: "Vendor [Official]", url: "https://example.com/note" }
    ]);
    expect(presentation.sections[1]?.items[1]?.sources).toEqual([
      { label: "X @claudedevs", url: "https://x.com/claudedevs/status/1" }
    ]);

    const card = renderRssPresentationToFeishuCard(presentation).card as {
      body: { elements: Array<{ tag: string; content?: string }> };
    };
    const modelLine = card.body.elements.find((element) => element.content?.includes("Claude Opus 5.6"))?.content ?? "";
    expect(modelLine).toBe(
      "• Claude Opus 5.6 与 Sonnet 5.6 发布 [Anthropic News ↗](https://www.anthropic.com/claude-opus-5-6-and-sonnet-5-6)"
    );
    const vendorLine =
      card.body.elements.find((element) => element.content?.includes("Vendor 官方工具更新"))?.content ?? "";
    expect(vendorLine).toContain("[Vendor \\[Official\\] ↗](https://example.com/note)");
    expect(vendorLine).not.toContain("\\\\");
    const xLine = card.body.elements.find((element) => element.content?.includes("ClaudeDevs"))?.content ?? "";
    expect(xLine).toBe("• ClaudeDevs 分享两则开发更新 [X @claudedevs ↗](https://x.com/claudedevs/status/1)");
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

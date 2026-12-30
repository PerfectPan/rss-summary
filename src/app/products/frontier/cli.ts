import { industryView, renderJsonIndustryBrief } from "../../render/layouts/industry.js";
import { renderViewMarkdown } from "../../render/markdown.js";
import { runRenderedProductCommand, type Writable } from "../shared/cli.js";
import { runProductFlow } from "../shared/flow.js";
import { collectIndustryBrief, industryEventIds } from "../shared/industry.js";

/** `rss-summary industry [--json] [--day YYYY-MM-DD] [--only-new] [--dry-run]` */
export async function runIndustryCommand(
  argv: string[],
  deps: { stdout?: Writable; stderr?: Writable } = {}
): Promise<number> {
  return runRenderedProductCommand(
    argv,
    deps,
    (config, render) =>
      runProductFlow(config, collectIndustryBrief(config), config.industryStateFile, industryEventIds, render),
    {
      json: renderJsonIndustryBrief,
      markdown: (document) => renderViewMarkdown(industryView(document))
    }
  );
}

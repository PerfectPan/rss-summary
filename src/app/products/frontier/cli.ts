import { industryView, renderJsonIndustryBrief } from "../../render/layouts/industry.js";
import { renderViewMarkdown } from "../../render/markdown.js";
import { runRenderedProductCommand, type Writable } from "../shared/cli.js";
import { runIndustryFlow } from "./flow.js";

/** `rss-summary industry [--json] [--day YYYY-MM-DD] [--only-new] [--dry-run]` */
export async function runIndustryCommand(
  argv: string[],
  deps: { stdout?: Writable; stderr?: Writable } = {}
): Promise<number> {
  return runRenderedProductCommand(argv, deps, runIndustryFlow, {
    json: renderJsonIndustryBrief,
    markdown: (document) => renderViewMarkdown(industryView(document))
  });
}

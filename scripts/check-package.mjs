import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

function requireFile(path) {
  if (!existsSync(path)) {
    throw new Error(`Packed package is missing ${path}`);
  }
}

function npmLsEffectJson(consumer) {
  try {
    return execFileSync("npm", ["ls", "effect", "--json"], { cwd: consumer, encoding: "utf8" });
  } catch (error) {
    if (typeof error?.stdout === "string" && error.stdout.trim().length > 0) {
      return error.stdout;
    }
    throw error;
  }
}

function rssSummaryEffectVersion(node) {
  const edge = node?.dependencies?.["rss-summary"];
  return edge?.dependencies?.effect?.version;
}

function collectEffectVersions(node, versions = new Set()) {
  if (!node || typeof node !== "object") {
    return versions;
  }
  for (const [name, child] of Object.entries(node.dependencies ?? {})) {
    if (name === "effect" && child && typeof child === "object" && typeof child.version === "string") {
      versions.add(child.version);
    }
    collectEffectVersions(child, versions);
  }
  return versions;
}

function run(command, args, cwd, env) {
  const options = { cwd, encoding: "utf8", env: env ?? process.env };
  try {
    return execFileSync(command, args, options);
  } catch (error) {
    if (error?.stdout) {
      process.stdout.write(error.stdout);
    }
    if (error?.stderr) {
      process.stderr.write(error.stderr);
    }
    throw error;
  }
}

const repository = fileURLToPath(new URL("..", import.meta.url));
const configuredCoreArchive = process.env.RIVUS_CORE_PACKAGE_TGZ?.trim();
const configuredCoreSha256 = process.env.RIVUS_CORE_PACKAGE_SHA256?.trim().toLowerCase();
const configuredCoreVersion = process.env.RIVUS_CORE_PACKAGE_VERSION?.trim();
if (configuredCoreVersion && (!/^\d+\.\d+\.\d+$/.test(configuredCoreVersion) || configuredCoreArchive)) {
  throw new Error("RIVUS_CORE_PACKAGE_VERSION must be an exact release version and cannot be combined with an archive");
}

const hostSpecs = configuredCoreArchive
  ? [resolve(configuredCoreArchive)]
  : configuredCoreVersion
    ? [`@rivus/agent@${configuredCoreVersion}`]
    : ["@rivus/agent@0.12.7", "@rivus/agent@0.18.0", "@rivus/agent@0.24.0"];

if (configuredCoreArchive) {
  if (!configuredCoreSha256 || !/^[0-9a-f]{64}$/.test(configuredCoreSha256)) {
    throw new Error("RIVUS_CORE_PACKAGE_SHA256 must be a 64-character lowercase SHA256 when an archive is configured");
  }
  requireFile(hostSpecs[0]);
  const actual = createHash("sha256").update(readFileSync(hostSpecs[0])).digest("hex");
  if (actual !== configuredCoreSha256) {
    throw new Error(`RIVUS_CORE_PACKAGE_TGZ SHA256 mismatch: expected ${configuredCoreSha256}, received ${actual}`);
  }
}

const expectedEffectVersion = "4.2.3";
const root = await mkdtemp(join(tmpdir(), "rss-summary-package-"));

try {
  const packed = JSON.parse(run("npm", ["pack", "--json", "--pack-destination", root], repository));
  const archive = join(root, packed[0].filename);

  // Tests live next to their sources under src/; the shipped package must not
  // contain any of them (or stray test helpers).
  const packagedTests = packed[0].files.map((entry) => entry.path).filter((path) => path.includes(".test."));
  if (packagedTests.length > 0) {
    throw new Error(`Packed package contains test files: ${packagedTests.join(", ")}`);
  }

  for (let index = 0; index < hostSpecs.length; index += 1) {
    const coreSpec = hostSpecs[index];
    const label = configuredCoreArchive ? "archive" : coreSpec.split("@").at(-1);
    const consumer = join(root, `consumer-${label}-${index}`);
    await mkdir(consumer);
    await writeFile(join(consumer, "package.json"), '{"private":true,"type":"module"}\n');
    run(
      "npm",
      [
        "install",
        "--ignore-scripts",
        "--no-audit",
        "--no-fund",
        "--package-lock=false",
        "--registry=https://registry.npmjs.org",
        archive,
        coreSpec
      ],
      consumer
    );

    const effectTree = JSON.parse(npmLsEffectJson(consumer));
    const resolvedEffect = rssSummaryEffectVersion(effectTree);
    if (resolvedEffect !== expectedEffectVersion) {
      throw new Error(
        `[${label}] rss-summary resolves effect to ${resolvedEffect ?? "none"} in the consumer tree; expected the pinned ${expectedEffectVersion}`
      );
    }
    const otherCopies = [...collectEffectVersions(effectTree)]
      .filter((version) => version !== expectedEffectVersion)
      .sort((a, b) => a.localeCompare(b));
    if (otherCopies.length > 0) {
      process.stdout.write(`check-package [${label}]: note — other effect copies: ${otherCopies.join(", ")}\n`);
    }

    const installed = join(consumer, "node_modules", "rss-summary");
    requireFile(join(installed, "dist", "app", "rivus", "plugin.d.ts"));
    requireFile(join(installed, "dist", "app", "rivus", "schedules.d.ts"));
    requireFile(join(installed, "docs", "development", "rivus-plugin.md"));
    requireFile(join(installed, "docs", "reference", "configuration.md"));
    requireFile(join(installed, "industry-feeds.json"));
    requireFile(join(installed, "news-topics.json"));
    run(
      process.execPath,
      [
        "--input-type=module",
        "--eval",
        `import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import * as rivusAgent from "@rivus/agent";
import plugin from "rss-summary/rivus-plugin";
import { jobs as scheduleJobs } from "rss-summary/rivus-schedules";
import { assertRivusPluginConforms } from "@rivus/agent/testing";
createRequire(import.meta.url).resolve("rss-summary/rivus-plugin");
createRequire(import.meta.url).resolve("rss-summary/rivus-schedules");
if (!Array.isArray(scheduleJobs) || scheduleJobs.length !== 5) {
  throw new Error("Expected 5 native Rivus v2 ScheduleJob definitions from rss-summary/rivus-schedules");
}
const installed = ${JSON.stringify(installed)};
const { loadEnvConfig } = await import(
  pathToFileURL(join(installed, "dist", "app", "config", "env.js")).href
);
const effectUrl = pathToFileURL(
  createRequire(join(installed, "package.json")).resolve("effect")
);
const { Effect } = await import(effectUrl.href);
const config = await Effect.runPromise(loadEnvConfig({}));
const expectedIndustrySourceCount = JSON.parse(
  readFileSync(join(installed, "industry-feeds.json"), "utf8")
).length;
if (config.industrySources.length !== expectedIndustrySourceCount) {
  throw new Error(
    "Packaged industry sources: expected " + expectedIndustrySourceCount +
      ", received " + config.industrySources.length
  );
}
const report = await assertRivusPluginConforms({
  deployment: {
    agentId: "rss-digest",
    endpointIds: [],
    pluginId: "rss-summary",
    profileId: "rss-digest",
    skills: { allow: [] },
    tools: { allow: ["rss-summary/generate-digest", "rss-summary/research-article", "rss-summary/generate-daily-ai-digest", "rss-summary/generate-news-brief", "rss-summary/generate-industry-brief"] }
  },
  plugin
});
if (report.pluginId !== "rss-summary") throw new Error("Unexpected Plugin conformance report");
const hostLabel = ${JSON.stringify(label)};
const readPresentation = rivusAgent.readAutomationPresentation;
if (hostLabel === "0.24.0" && typeof readPresentation !== "function") {
  throw new Error("Expected readAutomationPresentation for host " + hostLabel);
}
const automations = [];
plugin.register({
  registerAgentProfile: () => undefined,
  registerAutomation: (automation) => automations.push(automation),
  registerSkill: () => undefined,
  registerTool: () => undefined
});
if (automations.length !== 5) throw new Error("Expected 5 registered automations");
const expectedSchemaVersion =
  hostLabel === "0.12.7" || hostLabel === "0.18.0" ? 1 : hostLabel === "0.24.0" ? 2 : undefined;
for (const automation of automations) {
  if (typeof automation.createPresentation !== "function") {
    throw new Error("Missing createPresentation for " + automation.id);
  }
  const presentation = automation.createPresentation({
    occurrence: "2026-08-13T01:00:00.000Z",
    text: "# 标题\\n\\n说明\\n\\n## 模型发布\\n\\n1. 新模型发布 [↗ #1](https://example.com/a)\\n"
  });
  if (expectedSchemaVersion !== undefined && presentation?.schemaVersion !== expectedSchemaVersion) {
    throw new Error(
      "[" +
        hostLabel +
        "] " +
        automation.id +
        " expected schemaVersion " +
        expectedSchemaVersion +
        ", received " +
        presentation?.schemaVersion
    );
  }
  if (typeof readPresentation === "function") {
    readPresentation(presentation);
  }
}
process.stdout.write(
  "check-package [" +
    hostLabel +
    "]: verified 5 automation presentations" +
    (expectedSchemaVersion !== undefined ? " (schemaVersion " + expectedSchemaVersion + ")" : "") +
    "\\n"
);`
      ],
      consumer
    );

    const stateDir = join(consumer, "state");
    const binPath = join(consumer, "node_modules", ".bin", "rss-summary");
    requireFile(binPath);
    run(binPath, ["industry", "--json", "--dry-run"], consumer, {
      ...process.env,
      INDUSTRY_SOURCES: JSON.stringify([{ name: "fixture", url: "http://127.0.0.1:9/feed", tags: [] }]),
      FEED_STATE_FILE: join(stateDir, "feed-state.json"),
      INDUSTRY_STATE_FILE: join(stateDir, "industry-state.json"),
      FEED_RUN_LOG_DIR: join(stateDir, "runs")
    });

    process.stdout.write(`check-package [${label}]: ok (rss-summary/rivus-plugin + .bin/rss-summary)\n`);
  }
} finally {
  await rm(root, { force: true, recursive: true });
}

import { spawnSync } from "node:child_process";
import { lstat, readFile, realpath } from "node:fs/promises";
import path from "node:path";

const root = process.cwd();
const resolvedRoot = await realpath(root);

const ignoredDirNames = new Set([".git", ".omx", ".zcode", ".state", "coverage", "dist", "node_modules", "output"]);
const ignoredFiles = new Set(["AGENTS.md", "CONTRIBUTING.md", "SECURITY.md", "scripts/hygiene.mjs"]);

const sensitivePatterns = [
  { name: "local user path", pattern: /\/Users\/[A-Za-z0-9._-]+/gu },
  { name: "private token placeholder", pattern: /private-token/giu },
  { name: "internal domain placeholder", pattern: /internal-domain\.example/giu },
  { name: "private key header", pattern: /BEGIN [A-Z ]*PRIVATE KEY/gu },
  { name: "AWS access key", pattern: /AKIA[0-9A-Z]{16}/gu },
  { name: "GitHub token", pattern: /ghp_[A-Za-z0-9_]+/gu },
  { name: "Slack token", pattern: /xox[baprs]-[A-Za-z0-9-]+/gu }
];

const forbiddenTrackedPathPatterns = [
  /(^|\/)\.state\//iu,
  /(^|\/)\.local\//iu,
  /(^|\/)output\//iu,
  /(^|\/)\.omx\//iu,
  /(^|\/)\.zcode\//iu,
  /(^|\/)\.env(?:\.(?!example$)|$)/iu,
  /(^|\/)dist\//iu,
  /(^|\/)coverage\//iu,
  /\.log$/iu
];

const findings = [];
const toPosix = (value) => value.split(path.sep).join("/");
const isBinary = (buffer) => buffer.includes(0);

function isIgnoredFile(relativePath) {
  const posixPath = toPosix(relativePath);
  const parts = posixPath.split("/");
  return ignoredFiles.has(posixPath) || posixPath === ".git" || parts.slice(0, -1).some((d) => ignoredDirNames.has(d));
}

async function scanFile(filePath, relativePath) {
  if (isIgnoredFile(relativePath)) {
    return;
  }
  const fileStat = await lstat(filePath).catch((error) => {
    if (error?.code === "ENOENT" || error?.code === "ENOTDIR") {
      return null;
    }
    throw error;
  });
  if (!fileStat?.isFile() || fileStat.size > 5 * 1024 * 1024) {
    return;
  }
  if ((await realpath(filePath)) !== path.join(resolvedRoot, relativePath)) {
    return;
  }
  const buffer = await readFile(filePath);
  if (isBinary(buffer)) {
    return;
  }
  const lines = buffer.toString("utf8").split(/\r?\n/u);
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    for (const { name, pattern } of sensitivePatterns) {
      pattern.lastIndex = 0;
      if (pattern.test(line)) {
        findings.push({ file: toPosix(relativePath), line: index + 1, type: name });
      }
    }
  }
}

function scanWorkingTreeFiles() {
  const result = spawnSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], {
    cwd: root,
    encoding: "utf8"
  });
  if (result.status !== 0) {
    findings.push({ file: ".", line: 0, type: "git ls-files failed; cannot determine content scan scope" });
    return [];
  }
  return [...new Set(result.stdout.split("\0").filter(Boolean))];
}

function checkTrackedPrivateArtifacts() {
  const result = spawnSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8" });
  if (result.status !== 0) {
    findings.push({ file: ".", line: 0, type: "git ls-files failed; cannot verify tracked private paths" });
    return;
  }
  const tracked = result.stdout ? result.stdout.split("\0").filter(Boolean) : [];
  for (const file of tracked) {
    const posixPath = toPosix(file);
    for (const pattern of forbiddenTrackedPathPatterns) {
      if (pattern.test(posixPath)) {
        findings.push({ file: posixPath, line: 0, type: "tracked private or generated path" });
      }
    }
  }
}

async function checkPinnedDependencies() {
  const manifest = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
  for (const field of ["dependencies", "devDependencies"]) {
    const block = manifest[field];
    if (!block || typeof block !== "object") {
      continue;
    }
    for (const [name, specifier] of Object.entries(block)) {
      if (typeof specifier !== "string") {
        continue;
      }
      const isPinnedLintConfig =
        name === "@perfectpan/lint-config" && /^github:PerfectPan\/lint-config#v\d+\.\d+\.\d+$/u.test(specifier);
      const version = specifier.startsWith("npm:") ? specifier.slice(specifier.lastIndexOf("@") + 1) : specifier;
      if (!isPinnedLintConfig && !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u.test(version)) {
        findings.push({
          file: "package.json",
          line: 0,
          type: `unpinned ${field} entry ${name}@${specifier}; pin an exact version`
        });
      }
    }
  }
}

for (const relativePath of scanWorkingTreeFiles()) {
  await scanFile(path.join(root, relativePath), relativePath);
}
await checkPinnedDependencies();
checkTrackedPrivateArtifacts();

if (findings.length > 0) {
  process.stderr.write("Hygiene scan found sensitive, private, unpinned, or forbidden tracked content:\n");
  for (const finding of findings) {
    const location = finding.line > 0 ? `${finding.file}:${finding.line}` : finding.file;
    process.stderr.write(`- ${location} (${finding.type})\n`);
  }
  process.exitCode = 1;
} else {
  process.stdout.write("Hygiene scan passed.\n");
}

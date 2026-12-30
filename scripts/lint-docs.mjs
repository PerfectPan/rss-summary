import { execFileSync } from "node:child_process";
import { access, readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const externalTargetPattern = /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/iu;
const inlineLinkPattern = /\[[^\]]*\]\(\s*<?([^)\s>]+)>?[^)]*\)/gu;
const scanDirs = ["docs", "skills", "prompts"];

async function collectMarkdownFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true }).catch((error) => {
    if (error?.code === "ENOENT") {
      return [];
    }
    throw error;
  });
  const files = [];
  for (const entry of entries) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectMarkdownFiles(fullPath)));
    } else if (entry.isFile() && entry.name.endsWith(".md") && entry.name !== "0000-template.md") {
      files.push(fullPath);
    }
  }
  return files;
}

async function collectRootMarkdownFiles() {
  const entries = await readdir(repositoryRoot, { withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(".md"))
    .map((entry) => path.join(repositoryRoot, entry.name));
}

function loadNpmPacklist() {
  try {
    const output = execFileSync("npm", ["pack", "--dry-run", "--json"], {
      cwd: repositoryRoot,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"]
    });
    const parsed = JSON.parse(output);
    if (Array.isArray(parsed) && Array.isArray(parsed[0]?.files)) {
      return new Set(parsed[0].files.map((entry) => String(entry.path).replace(/\\/gu, "/")));
    }
  } catch {
    // Fall back to package.json#files matching when npm pack is unavailable in sandboxed runs.
  }
  return undefined;
}

function isPackagedPath(relPosix, packagedEntries, packlist) {
  if (packlist !== undefined) {
    return packlist.has(relPosix);
  }
  if (relPosix === "package.json" || relPosix === "LICENSE" || relPosix === "README.md") {
    return true;
  }
  const matchesEntry = packagedEntries.some((entry) => {
    const normalized = entry.replace(/\/+$/u, "");
    return relPosix === normalized || relPosix.startsWith(`${normalized}/`);
  });
  if (matchesEntry) {
    return true;
  }
  // npm implicitly includes README.md files in directories that contain packaged files (e.g. docs/README.md).
  if (path.posix.basename(relPosix) === "README.md") {
    const dir = path.posix.dirname(relPosix);
    return dir !== "." && packagedEntries.some((entry) => entry.startsWith(`${dir}/`));
  }
  return false;
}

const pkg = JSON.parse(await readFile(path.join(repositoryRoot, "package.json"), "utf8"));
const packagedEntries = Array.isArray(pkg.files) ? pkg.files.map((item) => String(item).replace(/^\.\//u, "")) : [];
const packlist = loadNpmPacklist();

const markdownFiles = [
  ...(await collectRootMarkdownFiles()),
  ...(await Promise.all(scanDirs.map((dir) => collectMarkdownFiles(path.join(repositoryRoot, dir))))).flat()
];

const failures = [];

for (const file of markdownFiles) {
  const relativeFile = path.relative(repositoryRoot, file).split(path.sep).join("/");
  const isPackagedDoc = isPackagedPath(relativeFile, packagedEntries, packlist);
  const contents = await readFile(file, "utf8");
  // Ignore fenced code blocks so example markdown snippets do not trigger false link failures.
  const withoutCode = contents.replace(/```[\s\S]*?```/gu, "");

  for (const match of withoutCode.matchAll(inlineLinkPattern)) {
    const target = match[1];
    if (externalTargetPattern.test(target)) {
      continue;
    }
    const targetPath = target.split("#")[0];
    if (!targetPath) {
      continue;
    }
    const linkBase = targetPath.startsWith("/") ? repositoryRoot : path.dirname(file);
    const resolved = path.resolve(linkBase, decodeURIComponent(targetPath.replace(/^\//u, "")));
    try {
      await access(resolved);
    } catch {
      failures.push(`${relativeFile}: broken relative link -> ${target}`);
      continue;
    }
    if (isPackagedDoc) {
      const targetRel = path.relative(repositoryRoot, resolved).split(path.sep).join("/");
      if (!isPackagedPath(targetRel, packagedEntries, packlist)) {
        failures.push(`${relativeFile}: packaged doc links to unpackaged file -> ${target} (resolved ${targetRel})`);
      }
    }
  }
}

if (failures.length > 0) {
  process.stderr.write(`${failures.join("\n")}\n`);
  process.exitCode = 1;
} else {
  process.stdout.write("Documentation link check passed.\n");
}

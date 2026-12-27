import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const docsRoot = path.join(root, "docs-site/src/content/docs");

function walkMarkdown(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkMarkdown(full));
    } else if (entry.name.endsWith(".md") || entry.name.endsWith(".mdx")) {
      results.push(full);
    }
  }
  return results;
}

test("docs-site sync strips nested frontmatter, rewrites relative links, and indexes all skills", () => {
  execFileSync(process.execPath, ["docs-site/scripts/sync-docs.mjs"], { cwd: root });

  const version = fs.readFileSync(path.join(root, "VERSION"), "utf8").trim();
  const skillIndex = JSON.parse(
    fs.readFileSync(path.join(root, "docs-site/src/generated/skills.json"), "utf8"),
  );
  assert.equal(skillIndex.version, version);
  assert.equal(skillIndex.skills.length, 6);

  const pages = walkMarkdown(docsRoot);
  assert.ok(pages.length >= 30);

  for (const page of pages) {
    const text = fs.readFileSync(page, "utf8");
    const rel = path.relative(root, page);
    const frontmatterMatch = text.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
    assert.ok(frontmatterMatch, `${rel} is missing top-level Starlight frontmatter`);
    const body = frontmatterMatch[2];

    assert.doesNotMatch(
      body,
      /^\s*---\nname:/m,
      `${rel} leaked raw nested YAML frontmatter into the rendered body`,
    );
    assert.doesNotMatch(
      body,
      /\]\((?:\.\/)?references\/[^)]+\.md\)/,
      `${rel} still contains an unrewritten relative references/ link`,
    );
    assert.doesNotMatch(
      body,
      /\]\((?:\.\/)?plugins\/[^)]+\)/,
      `${rel} still contains an unrewritten relative plugins/ link`,
    );
  }

  for (const skill of skillIndex.skills) {
    const chatgptPage = path.join(docsRoot, "skills", skill.slug, "chatgpt.md");
    const text = fs.readFileSync(chatgptPage, "utf8");
    const body = text.replace(/^---\n[\s\S]*?\n---\n/, "");
    assert.doesNotMatch(body, /^\s*#\s+/m, `${skill.slug}/chatgpt.md has a duplicate H1 heading`);
  }
});

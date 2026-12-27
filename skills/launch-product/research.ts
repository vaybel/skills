import { closeMCPClient } from "../../client.js";
import { compareBlanks, getBlank, listBlanks, type BlankSection } from "../../servers/vaybel/index.js";
import { isDirectRun, looksLikeUuid, preflightEnvironment } from "../shared.js";

const VALID_SECTIONS: ReadonlySet<string> = new Set([
  "overview",
  "materials",
  "sizing",
  "construction",
]);

const VALID_FLAGS: ReadonlySet<string> = new Set([
  "--products",
  "--section",
  "--offset",
  "--search",
  "--category",
  "--technique",
]);

export interface ResearchOptions {
  ids?: string[];
  section: BlankSection;
  offset: number;
  search?: string;
  category?: string;
  technique?: string;
}

export function parseResearchArgs(args: string[]): ResearchOptions {
  if (args.includes("--help") || args.includes("-h")) {
    throw new Error(
      "Use --search/--category/--technique to discover blanks, or --products UUID[,UUID] --section overview|materials|sizing|construction.",
    );
  }

  const options: Record<string, string> = {};
  for (let i = 0; i < args.length; i += 2) {
    const key = args[i];
    const value = args[i + 1];
    if (!key || !VALID_FLAGS.has(key) || !value || value.startsWith("--")) {
      throw new Error(
        "Use --search/--category/--technique to discover blanks, or --products UUID[,UUID] --section overview|materials|sizing|construction.",
      );
    }
    options[key] = value;
  }

  const section = options["--section"] || "overview";
  if (!VALID_SECTIONS.has(section)) {
    throw new Error("Unknown research section.");
  }

  const offset = Number(options["--offset"] || 0);
  if (!Number.isInteger(offset) || offset < 0 || offset > 10000) {
    throw new Error("Offset must be an integer from 0 to 10000.");
  }

  const ids = options["--products"]?.split(",").map((id) => id.trim());
  if (
    ids &&
    (ids.some((id) => !looksLikeUuid(id)) ||
      ids.length === 0 ||
      ids.length > 4 ||
      new Set(ids).size !== ids.length)
  ) {
    throw new Error("Provide one to four distinct full product UUIDs from discovery.");
  }

  return {
    ...(ids ? { ids } : {}),
    section: section as BlankSection,
    offset,
    ...(options["--search"] ? { search: options["--search"] } : {}),
    ...(options["--category"] ? { category: options["--category"] } : {}),
    ...(options["--technique"] ? { technique: options["--technique"] } : {}),
  };
}

export async function runBlankResearch(options: ResearchOptions): Promise<unknown> {
  preflightEnvironment();
  if (options.ids) {
    if (options.ids.length === 1) {
      return getBlank({
        product_id: options.ids[0]!,
        section: options.section,
        offset: options.offset,
      });
    }
    return compareBlanks({
      product_ids: options.ids,
      section: options.section,
      offset: options.offset,
    });
  }

  return listBlanks({
    ...(options.search ? { search: options.search } : {}),
    ...(options.category ? { category: options.category } : {}),
    ...(options.technique ? { technique: options.technique } : {}),
    limit: 20,
  });
}

async function main(): Promise<void> {
  const options = parseResearchArgs(process.argv.slice(2));
  try {
    const result = await runBlankResearch(options);
    console.log(JSON.stringify(result, null, 2));
  } finally {
    await closeMCPClient();
  }
}

if (isDirectRun(import.meta.url)) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}

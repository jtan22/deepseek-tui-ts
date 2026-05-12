import { readFileSync, readdirSync, statSync } from "fs";
import { join, relative } from "path";
import {
  ApprovalRequirement,
  type ToolContext,
  type ToolResult,
  type ToolSpec,
  resolvePath,
  success,
  error,
} from "./spec.js";

const MAX_RESULTS = 100;
const MAX_FILE_SIZE = 10 * 1024 * 1024;

interface GrepMatch {
  file: string;
  lineNumber: number;
  line: string;
}

function shouldSkip(name: string): boolean {
  const skip = [
    "node_modules",
    ".git",
    "dist",
    "build",
    ".next",
    "target",
    "__pycache__",
    ".venv",
  ];
  return skip.includes(name);
}

function* walkFiles(dir: string): Generator<string> {
  let entries;
  try {
    entries = readdirSync(dir);
  } catch {
    return;
  }

  for (const entry of entries) {
    if (shouldSkip(entry)) continue;
    const fullPath = join(dir, entry);
    try {
      const stat = statSync(fullPath);
      if (stat.isDirectory()) {
        yield* walkFiles(fullPath);
      } else if (stat.isFile() && stat.size < MAX_FILE_SIZE) {
        yield fullPath;
      }
    } catch {
      continue;
    }
  }
}

export const grepFilesTool: ToolSpec = {
  name: "grep_files",
  description:
    "Search for a regex pattern in workspace files. Use this instead of grep -r or rg in exec_shell. Returns matching lines with file paths and line numbers.",
  inputSchema: {
    type: "object",
    properties: {
      pattern: {
        type: "string",
        description: "Regular expression pattern to search for",
      },
      path: {
        type: "string",
        description:
          "Directory or file to search (relative to workspace, default: .)",
      },
      include: {
        type: "array",
        items: { type: "string" },
        description: "Glob patterns to include (e.g. ['*.ts', '*.js'])",
      },
    },
    required: ["pattern"],
  },
  approvalRequirement: ApprovalRequirement.None,

  async execute(
    input: Record<string, unknown>,
    context: ToolContext
  ): Promise<ToolResult> {
    const pattern = input.pattern as string;
    if (!pattern) return error("Missing required parameter: pattern");

    const searchPath = resolvePath(
      context.workspace,
      (input.path as string) ?? "."
    );

    let regex: RegExp;
    try {
      regex = new RegExp(pattern, "g");
    } catch (e) {
      return error(`Invalid regex pattern: ${(e as Error).message}`);
    }

    const includes = input.include as string[] | undefined;
    const matches: GrepMatch[] = [];

    for (const filePath of walkFiles(searchPath)) {
      if (matches.length >= MAX_RESULTS) break;

      if (includes && includes.length > 0) {
        const matchesInclude = includes.some((pat) => {
          const ext = pat.replace("*", "");
          return filePath.endsWith(ext);
        });
        if (!matchesInclude) continue;
      }

      let content: string;
      try {
        content = readFileSync(filePath, "utf-8");
      } catch {
        continue;
      }

      const lines = content.split("\n");
      for (let i = 0; i < lines.length; i++) {
        if (matches.length >= MAX_RESULTS) break;
        regex.lastIndex = 0;
        if (regex.test(lines[i])) {
          matches.push({
            file: relative(context.workspace, filePath),
            lineNumber: i + 1,
            line: lines[i].slice(0, 200),
          });
        }
      }
    }

    if (matches.length === 0) {
      return success("No matches found.");
    }

    const output = matches
      .map((m) => `${m.file}:${m.lineNumber}: ${m.line}`)
      .join("\n");

    const suffix =
      matches.length >= MAX_RESULTS
        ? `\n\n(showing first ${MAX_RESULTS} results)`
        : "";

    return success(output + suffix);
  },
};

import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, statSync } from "fs";
import { join, dirname } from "path";
import {
  ApprovalRequirement,
  type ToolContext,
  type ToolResult,
  type ToolSpec,
  resolvePath,
  success,
  error,
} from "./spec.js";

export const readFileTool: ToolSpec = {
  name: "read_file",
  description:
    "Read a UTF-8 file from the workspace. Use this instead of cat/head/tail in exec_shell.",
  inputSchema: {
    type: "object",
    properties: {
      path: {
        type: "string",
        description: "Path to the file (relative to workspace or absolute)",
      },
    },
    required: ["path"],
  },
  approvalRequirement: ApprovalRequirement.None,

  async execute(
    input: Record<string, unknown>,
    context: ToolContext
  ): Promise<ToolResult> {
    const pathStr = input.path as string;
    if (!pathStr) return error("Missing required parameter: path");

    const filePath = resolvePath(context.workspace, pathStr);

    if (!existsSync(filePath)) {
      return error(`File not found: ${filePath}`);
    }

    try {
      const contents = readFileSync(filePath, "utf-8");
      return success(contents);
    } catch (e) {
      return error(`Failed to read file: ${(e as Error).message}`);
    }
  },
};

export const writeFileTool: ToolSpec = {
  name: "write_file",
  description:
    "Write content to a file. Creates parent directories if needed. Use for creating new files or complete overwrites.",
  inputSchema: {
    type: "object",
    properties: {
      path: {
        type: "string",
        description: "Path to the file (relative to workspace or absolute)",
      },
      content: {
        type: "string",
        description: "Content to write to the file",
      },
    },
    required: ["path", "content"],
  },
  approvalRequirement: ApprovalRequirement.WhenDangerous,

  async execute(
    input: Record<string, unknown>,
    context: ToolContext
  ): Promise<ToolResult> {
    const pathStr = input.path as string;
    const content = input.content as string;
    if (!pathStr) return error("Missing required parameter: path");
    if (content === undefined) return error("Missing required parameter: content");

    const filePath = resolvePath(context.workspace, pathStr);

    try {
      mkdirSync(dirname(filePath), { recursive: true });
      writeFileSync(filePath, content, "utf-8");
      return success(`Written ${content.length} bytes to ${filePath}`);
    } catch (e) {
      return error(`Failed to write file: ${(e as Error).message}`);
    }
  },
};

export const editFileTool: ToolSpec = {
  name: "edit_file",
  description:
    "Make a targeted edit to a file by replacing an exact string match. More efficient than rewriting the entire file.",
  inputSchema: {
    type: "object",
    properties: {
      path: {
        type: "string",
        description: "Path to the file",
      },
      old_string: {
        type: "string",
        description: "The exact text to find and replace",
      },
      new_string: {
        type: "string",
        description: "The replacement text",
      },
    },
    required: ["path", "old_string", "new_string"],
  },
  approvalRequirement: ApprovalRequirement.WhenDangerous,

  async execute(
    input: Record<string, unknown>,
    context: ToolContext
  ): Promise<ToolResult> {
    const pathStr = input.path as string;
    const oldStr = input.old_string as string;
    const newStr = input.new_string as string;
    if (!pathStr) return error("Missing required parameter: path");
    if (!oldStr) return error("Missing required parameter: old_string");
    if (newStr === undefined) return error("Missing required parameter: new_string");

    const filePath = resolvePath(context.workspace, pathStr);

    if (!existsSync(filePath)) {
      return error(`File not found: ${filePath}`);
    }

    try {
      const contents = readFileSync(filePath, "utf-8");
      const occurrences = contents.split(oldStr).length - 1;

      if (occurrences === 0) {
        return error(
          `old_string not found in ${filePath}. Make sure it matches exactly.`
        );
      }

      if (occurrences > 1) {
        return error(
          `old_string found ${occurrences} times in ${filePath}. Provide more context to make it unique.`
        );
      }

      const updated = contents.replace(oldStr, newStr);
      writeFileSync(filePath, updated, "utf-8");
      return success(`Edited ${filePath}`);
    } catch (e) {
      return error(`Failed to edit file: ${(e as Error).message}`);
    }
  },
};

export const listDirTool: ToolSpec = {
  name: "list_dir",
  description:
    "List directory contents. Returns file names with type indicators (/ for dirs).",
  inputSchema: {
    type: "object",
    properties: {
      path: {
        type: "string",
        description: "Directory path (relative to workspace, default: .)",
      },
    },
    required: [],
  },
  approvalRequirement: ApprovalRequirement.None,

  async execute(
    input: Record<string, unknown>,
    context: ToolContext
  ): Promise<ToolResult> {
    const pathStr = (input.path as string) ?? ".";
    const dirPath = resolvePath(context.workspace, pathStr);

    if (!existsSync(dirPath)) {
      return error(`Directory not found: ${dirPath}`);
    }

    try {
      const entries = readdirSync(dirPath);
      const lines = entries.map((entry) => {
        const fullPath = join(dirPath, entry);
        try {
          const stat = statSync(fullPath);
          return stat.isDirectory() ? `${entry}/` : entry;
        } catch {
          return entry;
        }
      });
      return success(lines.join("\n") || "(empty directory)");
    } catch (e) {
      return error(`Failed to list directory: ${(e as Error).message}`);
    }
  },
};

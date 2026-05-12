import type { Tool } from "../models/index.js";
import type { ToolContext, ToolResult, ToolSpec } from "./spec.js";
import { shellTool } from "./shell.js";
import { readFileTool, writeFileTool, editFileTool, listDirTool } from "./file.js";
import { grepFilesTool } from "./search.js";

export class ToolRegistry {
  private tools: Map<string, ToolSpec> = new Map();

  register(tool: ToolSpec): void {
    this.tools.set(tool.name, tool);
  }

  get(name: string): ToolSpec | undefined {
    return this.tools.get(name);
  }

  async execute(
    name: string,
    input: Record<string, unknown>,
    context: ToolContext
  ): Promise<ToolResult> {
    const tool = this.tools.get(name);
    if (!tool) {
      return { content: `Unknown tool: ${name}`, isError: true };
    }
    return tool.execute(input, context);
  }

  toApiTools(): Tool[] {
    return Array.from(this.tools.values()).map((tool) => ({
      type: "function" as const,
      function: {
        name: tool.name,
        description: tool.description,
        parameters: tool.inputSchema,
      },
    }));
  }

  list(): ToolSpec[] {
    return Array.from(this.tools.values());
  }
}

export function createDefaultRegistry(): ToolRegistry {
  const registry = new ToolRegistry();
  registry.register(shellTool);
  registry.register(readFileTool);
  registry.register(writeFileTool);
  registry.register(editFileTool);
  registry.register(listDirTool);
  registry.register(grepFilesTool);
  return registry;
}

export interface ToolContext {
  workspace: string;
  trustMode: boolean;
  autoApprove: boolean;
}

export interface ToolResult {
  content: string;
  isError: boolean;
}

export function success(content: string): ToolResult {
  return { content, isError: false };
}

export function error(content: string): ToolResult {
  return { content, isError: true };
}

export enum ApprovalRequirement {
  None = "none",
  Always = "always",
  WhenDangerous = "when_dangerous",
}

export interface ToolSpec {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  approvalRequirement: ApprovalRequirement;
  execute(input: Record<string, unknown>, context: ToolContext): Promise<ToolResult>;
}

export function resolvePath(workspace: string, inputPath: string): string {
  if (inputPath.startsWith("/")) {
    return inputPath;
  }
  return `${workspace}/${inputPath}`;
}

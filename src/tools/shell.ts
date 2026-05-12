import { spawn } from "child_process";
import {
  ApprovalRequirement,
  type ToolContext,
  type ToolResult,
  type ToolSpec,
  success,
  error,
} from "./spec.js";

const DEFAULT_TIMEOUT_MS = 120_000;

export interface ShellResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  durationMs: number;
  timedOut: boolean;
}

export async function executeCommand(
  command: string,
  cwd: string,
  timeoutMs: number = DEFAULT_TIMEOUT_MS
): Promise<ShellResult> {
  const start = Date.now();

  return new Promise((resolve) => {
    const child = spawn("sh", ["-c", command], {
      cwd,
      env: { ...process.env },
      stdio: ["ignore", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";
    let timedOut = false;

    child.stdout.on("data", (data: Buffer) => {
      stdout += data.toString();
    });

    child.stderr.on("data", (data: Buffer) => {
      stderr += data.toString();
    });

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGTERM");
      setTimeout(() => child.kill("SIGKILL"), 5000);
    }, timeoutMs);

    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({
        exitCode: code,
        stdout,
        stderr,
        durationMs: Date.now() - start,
        timedOut,
      });
    });

    child.on("error", (err) => {
      clearTimeout(timer);
      resolve({
        exitCode: null,
        stdout,
        stderr: err.message,
        durationMs: Date.now() - start,
        timedOut: false,
      });
    });
  });
}

export const shellTool: ToolSpec = {
  name: "exec_shell",
  description:
    "Execute a shell command in the workspace directory. Returns stdout, stderr, and exit code. Use for running builds, tests, git commands, installations, etc.",
  inputSchema: {
    type: "object",
    properties: {
      command: {
        type: "string",
        description: "The shell command to execute",
      },
      timeout_ms: {
        type: "number",
        description: `Timeout in milliseconds (default: ${DEFAULT_TIMEOUT_MS})`,
      },
    },
    required: ["command"],
  },
  approvalRequirement: ApprovalRequirement.WhenDangerous,

  async execute(
    input: Record<string, unknown>,
    context: ToolContext
  ): Promise<ToolResult> {
    const command = input.command as string;
    if (!command) {
      return error("Missing required parameter: command");
    }

    const timeoutMs = (input.timeout_ms as number) ?? DEFAULT_TIMEOUT_MS;
    const result = await executeCommand(command, context.workspace, timeoutMs);

    let output = "";
    if (result.stdout) {
      output += result.stdout;
    }
    if (result.stderr) {
      output += (output ? "\n" : "") + `[stderr]\n${result.stderr}`;
    }

    if (result.timedOut) {
      return error(`Command timed out after ${timeoutMs}ms.\n${output}`);
    }

    if (result.exitCode !== 0) {
      return error(`Exit code ${result.exitCode}\n${output}`);
    }

    return success(output || "(no output)");
  },
};

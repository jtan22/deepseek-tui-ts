#!/usr/bin/env node

import { createInterface } from "readline";
import { program } from "commander";
import chalk from "chalk";
import { loadConfig } from "./config/index.js";
import { Engine, type AgentMode, type EngineCallbacks } from "./core/engine.js";
import { startTui } from "./tui/index.js";

const VERSION = "0.2.0";

program
  .name("deepseek")
  .version(VERSION)
  .description("Terminal-native TUI and CLI for DeepSeek models")
  .option("-p, --prompt <text>", "Send a one-shot prompt (non-interactive)")
  .option("--yolo", "YOLO mode: auto-approve all tool executions")
  .option("--no-tui", "Use basic readline REPL instead of Ink TUI")
  .option("--model <model>", "Model to use")
  .option("--endpoint <url>", "API endpoint URL (default: LM Studio localhost)")
  .option("-w, --workspace <path>", "Workspace directory")
  .parse();

const opts = program.opts();

async function main(): Promise<void> {
  const mode: AgentMode = opts.yolo ? "yolo" : "agent";
  const config = loadConfig({
    model: opts.model,
    workspace: opts.workspace,
    apiEndpoint: opts.endpoint,
  });

  const engine = new Engine({ config, mode });

  if (opts.prompt) {
    await runOneShotPrompt(engine, opts.prompt);
  } else if (opts.tui === false) {
    await runRepl(engine, mode);
  } else {
    startTui(engine, mode);
  }
}

async function runOneShotPrompt(
  engine: Engine,
  prompt: string
): Promise<void> {
  const callbacks = createCallbacks();
  await engine.processUserMessage(prompt, callbacks);
  console.log();
}

async function runRepl(engine: Engine, mode: AgentMode): Promise<void> {
  console.log(
    chalk.blue(`DeepSeek TUI v${VERSION}`) +
      chalk.gray(` | mode: ${mode} | /help for commands`)
  );
  console.log();

  const rl = createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  const promptStr = chalk.green("you> ");

  const askQuestion = (): void => {
    rl.question(promptStr, async (input) => {
      const trimmed = input.trim();
      if (!trimmed) {
        askQuestion();
        return;
      }

      if (trimmed.startsWith("/")) {
        const handled = handleCommand(trimmed, engine);
        if (handled === "exit") {
          rl.close();
          return;
        }
        askQuestion();
        return;
      }

      console.log();
      const callbacks = createCallbacks();

      try {
        await engine.processUserMessage(trimmed, callbacks);
      } catch (err) {
        console.error(chalk.red(`\nError: ${(err as Error).message}`));
      }

      console.log();
      askQuestion();
    });
  };

  rl.on("close", () => {
    console.log(chalk.gray("\nGoodbye!"));
    process.exit(0);
  });

  askQuestion();
}

function createCallbacks(): EngineCallbacks {
  return {
    onToken: (text) => {
      process.stdout.write(text);
    },
    onThinking: (text) => {
      process.stdout.write(chalk.dim(text));
    },
    onToolStart: (name, input) => {
      const summary =
        name === "exec_shell"
          ? (input.command as string)
          : JSON.stringify(input).slice(0, 80);
      console.log(chalk.yellow(`\n[tool] ${name}: ${summary}`));
    },
    onToolResult: (_name, result, isError) => {
      const preview = result.slice(0, 200);
      if (isError) {
        console.log(chalk.red(`[result] ${preview}`));
      } else {
        console.log(chalk.gray(`[result] ${preview}`));
      }
    },
    onError: (err) => {
      console.error(chalk.red(`[error] ${err.message}`));
    },
    onApprovalNeeded: async (toolName, input) => {
      const summary = JSON.stringify(input).slice(0, 100);
      console.log(chalk.yellow(`\n[approval] ${toolName}: ${summary}`));
      const answer = await new Promise<string>((resolve) => {
        const approvalRl = createInterface({
          input: process.stdin,
          output: process.stdout,
        });
        approvalRl.question(chalk.yellow("  Allow? [y/N] "), (ans) => {
          approvalRl.close();
          resolve(ans);
        });
      });
      return answer.toLowerCase().startsWith("y");
    },
  };
}

function handleCommand(input: string, engine: Engine): "exit" | "handled" {
  const parts = input.split(/\s+/);
  const cmd = parts[0];

  switch (cmd) {
    case "/exit":
    case "/quit":
    case "/q":
      return "exit";

    case "/mode": {
      const newMode = parts[1] as AgentMode | undefined;
      if (newMode && ["plan", "agent", "yolo"].includes(newMode)) {
        engine.setMode(newMode);
        console.log(chalk.blue(`Mode set to: ${newMode}`));
      } else {
        console.log(chalk.gray("Usage: /mode <plan|agent|yolo>"));
      }
      return "handled";
    }

    case "/help":
      console.log(chalk.blue("\nCommands:"));
      console.log("  /mode <plan|agent|yolo>  - Change agent mode");
      console.log("  /exit, /quit, /q         - Exit");
      console.log("  /help                    - Show this help");
      console.log();
      return "handled";

    default:
      console.log(chalk.gray(`Unknown command: ${cmd}. Try /help`));
      return "handled";
  }
}

main().catch((err) => {
  console.error(chalk.red(`Fatal: ${err.message}`));
  process.exit(1);
});

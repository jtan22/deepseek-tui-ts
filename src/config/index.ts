import { readFileSync, existsSync } from "fs";
import { join } from "path";
import { homedir } from "os";

export interface Config {
  apiKey: string;
  apiEndpoint: string;
  model: string;
  maxTokens: number;
  temperature: number;
  workspace: string;
  provider: ApiProvider;
  maxSubagents: number;
}

export type ApiProvider =
  | "deepseek"
  | "openai"
  | "nvidia"
  | "fireworks"
  | "ollama"
  | "lmstudio"
  | "custom";

export const DEFAULT_MODEL = "deepseek-r1-distill-qwen-32b";
export const DEFAULT_ENDPOINT = "http://localhost:1234/v1/chat/completions";
export const DEFAULT_MAX_TOKENS = 8192;
export const DEFAULT_TEMPERATURE = 0.0;
export const DEFAULT_MAX_SUBAGENTS = 5;

export function loadConfig(overrides?: Partial<Config>): Config {
  const configDir = join(homedir(), ".deepseek");
  const configPath = join(configDir, "config.json");

  let fileConfig: Partial<Config> = {};
  if (existsSync(configPath)) {
    try {
      fileConfig = JSON.parse(readFileSync(configPath, "utf-8"));
    } catch {
      // ignore malformed config
    }
  }

  const apiKey =
    overrides?.apiKey ??
    fileConfig.apiKey ??
    process.env.DEEPSEEK_API_KEY ??
    "lm-studio";

  const workspace = overrides?.workspace ?? process.cwd();

  return {
    apiKey,
    apiEndpoint:
      overrides?.apiEndpoint ??
      fileConfig.apiEndpoint ??
      process.env.DEEPSEEK_API_ENDPOINT ??
      DEFAULT_ENDPOINT,
    model:
      overrides?.model ?? fileConfig.model ?? process.env.DEEPSEEK_MODEL ?? DEFAULT_MODEL,
    maxTokens: overrides?.maxTokens ?? fileConfig.maxTokens ?? DEFAULT_MAX_TOKENS,
    temperature: overrides?.temperature ?? fileConfig.temperature ?? DEFAULT_TEMPERATURE,
    workspace,
    provider: overrides?.provider ?? fileConfig.provider ?? "deepseek",
    maxSubagents:
      overrides?.maxSubagents ?? fileConfig.maxSubagents ?? DEFAULT_MAX_SUBAGENTS,
  };
}

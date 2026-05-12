# Architecture Guide

Detailed explanation of every file, their purpose, and how they fit together.

---

## Project Structure

```
DeepSeek-TUI-TS/
├── package.json
├── tsconfig.json
├── .gitignore
├── ROADMAP.md
└── src/
    ├── index.ts              ← entry point
    ├── config/index.ts       ← configuration
    ├── models/index.ts       ← type definitions
    ├── client/index.ts       ← HTTP streaming client
    ├── core/engine.ts        ← agent loop (the brain)
    └── tools/
        ├── spec.ts           ← tool interface contract
        ├── registry.ts       ← tool collection manager
        ├── shell.ts          ← exec_shell tool
        ├── file.ts           ← read/write/edit/list tools
        └── search.ts         ← grep_files tool
```

---

## 1. `package.json` — Project Definition

This tells Node.js what this project is, what it depends on, and how to run it.

**Key parts:**
- `"type": "module"` — Uses ESM imports (`import/export`) instead of CommonJS (`require`)
- `"bin": { "deepseek": "dist/index.js" }` — When installed globally, provides the `deepseek` command
- `"scripts"`:
  - `npm run dev` → runs `tsx src/index.ts` (TypeScript directly, no compile step needed for development)
  - `npm run build` → runs `tsc` (compiles to JavaScript in `dist/`)
  - `npm start` → runs the compiled `dist/index.js`

**Dependencies:**
| Package | Purpose |
|---------|---------|
| `chalk` | Terminal colors (green prompt, yellow tool calls, red errors) |
| `commander` | CLI argument parsing (`--model`, `--yolo`, `-p`) |
| `eventsource-parser` | Declared but not yet used — for SSE parsing in future |
| `glob` | Declared for future file glob operations |
| `uuid` | Generate unique IDs for tool calls |

---

## 2. `tsconfig.json` — TypeScript Compiler Config

Tells TypeScript how strict to be and how to compile:
- `"strict": true` — All strict checks enabled (null safety, etc.)
- `"module": "ESNext"` — Output ES modules
- `"target": "ES2022"` — Use modern JavaScript features (top-level await, etc.)
- `"rootDir": "src"` → `"outDir": "dist"` — Source lives in `src/`, compiled JS goes to `dist/`

---

## 3. `src/models/index.ts` — Type Definitions

This file defines the **shapes of data** that flow between the client and the API. No logic — purely type declarations.

**Core types and their relationships:**

```
MessageRequest (what we SEND to the API)
├── model: string
├── messages: Message[]          ← the conversation history
├── tools: Tool[]                ← what tools the model can call
├── stream: boolean              ← we always set this to true
└── temperature, max_tokens...

Message (a single turn in the conversation)
├── role: "system" | "user" | "assistant" | "tool"
└── content: ContentBlock[]      ← one message can have multiple blocks

ContentBlock (one piece of content inside a message)
├── TextBlock        → { type: "text", text: "..." }
├── ThinkingBlock    → { type: "thinking", thinking: "..." }  (model's reasoning)
├── ToolUseBlock     → { type: "tool_use", id, name, input }  (model wants to call a tool)
└── ToolResultBlock  → { type: "tool_result", tool_use_id, content }  (result we send back)

Tool (describes a tool to the API)
└── function: { name, description, parameters (JSON Schema) }

StreamEvent (what we RECEIVE during streaming)
└── choices[].delta → partial content, partial tool_calls
```

**Why it matters:** The entire system speaks in `Message[]`. User messages, assistant responses, tool calls, and tool results are all `Message` objects with different `ContentBlock` types inside.

---

## 4. `src/config/index.ts` — Configuration Loading

**Purpose:** Resolve the final configuration from multiple sources with a priority order.

**Priority (highest wins):**
1. CLI flags (`--model`, `--endpoint`)
2. Config file (`~/.deepseek/config.json`)
3. Environment variables (`DEEPSEEK_API_KEY`, `DEEPSEEK_MODEL`, `DEEPSEEK_API_ENDPOINT`)
4. Hardcoded defaults

**Defaults (tailored for LM Studio):**
```typescript
DEFAULT_MODEL = "deepseek-r1-distill-qwen-32b"
DEFAULT_ENDPOINT = "http://localhost:1234/v1/chat/completions"
apiKey defaults to "lm-studio" (placeholder — LM Studio doesn't validate it)
```

**The `Config` interface** is passed to the `DeepSeekClient` and `Engine` — it's the single source of truth for "where to connect" and "what model to use."

---

## 5. `src/client/index.ts` — Streaming HTTP Client

**Purpose:** Send messages to the LLM API and parse the streaming response (Server-Sent Events).

**How streaming works:**

The OpenAI-compatible API returns data as SSE — a series of `data: {...}` lines, each containing a small JSON chunk. For a response like "Hello, world!" you might receive:

```
data: {"choices":[{"delta":{"content":"Hello"}}]}
data: {"choices":[{"delta":{"content":","}}]}
data: {"choices":[{"delta":{"content":" world"}}]}
data: {"choices":[{"delta":{"content":"!"}}]}
data: [DONE]
```

**The class has three main responsibilities:**

1. **`streamChat(messages, tools, callbacks)`** — The main method. Sends the request, reads the stream byte-by-byte, splits into SSE lines, parses each JSON event.

2. **Tool call accumulation** — Tool calls arrive in fragments across multiple SSE events:
   ```
   event 1: tool_calls[0].id = "call_abc", function.name = "read"
   event 2: tool_calls[0].function.name = "_file"  (appended)
   event 3: tool_calls[0].function.arguments = '{"path":'
   event 4: tool_calls[0].function.arguments = '"src/index.ts"}'
   ```
   The `accumulateToolCall` method stitches these fragments together. When the stream ends, `flushToolCalls` parses the complete JSON arguments and fires `callbacks.onToolCall`.

3. **`formatMessages()`** — Converts our internal `Message[]` format to what the OpenAI-compatible API expects (different wire format for tool messages).

**Callbacks pattern:** Instead of returning a value, `streamChat` calls callback functions as data arrives — this enables real-time display of tokens as they stream in.

---

## 6. `src/tools/spec.ts` — Tool Interface Contract

**Purpose:** Define what every tool must look like and provide shared utilities.

```typescript
interface ToolSpec {
  name: string;                    // "exec_shell", "read_file", etc.
  description: string;             // Shown to the LLM so it knows when to use it
  inputSchema: Record<string, unknown>;  // JSON Schema for the tool's parameters
  approvalRequirement: ApprovalRequirement;  // Does this need user approval?
  execute(input, context): Promise<ToolResult>;  // Actually run the tool
}
```

**`ToolContext`** — Passed to every tool execution:
- `workspace` — The directory we're working in (e.g., `/Users/jtan3/dev/myproject`)
- `trustMode` — Whether to allow paths outside workspace
- `autoApprove` — Whether to skip approval prompts (YOLO mode)

**`ToolResult`** — What every tool returns:
- `content: string` — The text result (shown to the model)
- `isError: boolean` — Whether it failed

**`ApprovalRequirement`** — Three levels:
- `None` — Always safe (read_file, list_dir, grep)
- `WhenDangerous` — Needs approval in agent mode (shell, write, edit)
- `Always` — Always needs approval (not used yet)

**`resolvePath()`** — Helper that converts relative paths to absolute: `"src/index.ts"` → `"/Users/jtan3/dev/myproject/src/index.ts"`

---

## 7. `src/tools/registry.ts` — Tool Collection Manager

**Purpose:** A container that holds all registered tools and provides lookup/execution.

**Methods:**
- `register(tool)` — Add a tool to the registry
- `get(name)` — Look up a tool by name (used for approval checks)
- `execute(name, input, context)` — Find and run a tool
- `toApiTools()` — Convert all tools to the API format (sent to the LLM so it knows what's available)

**`createDefaultRegistry()`** — Factory function that creates a registry pre-loaded with all 6 built-in tools. This is called once when the Engine starts.

---

## 8. `src/tools/shell.ts` — Shell Execution Tool

**Purpose:** Run shell commands in the workspace directory.

**How `executeCommand` works:**
1. Spawns `sh -c "<command>"` as a child process
2. Captures stdout and stderr into strings
3. Sets a timeout (default 2 minutes) — kills the process if exceeded
4. Returns exit code, output, duration, and whether it timed out

**The `shellTool` object:**
- Name: `exec_shell`
- Approval: `WhenDangerous` — In agent mode, the user must approve each command
- The `execute` method calls `executeCommand`, then formats the output. Errors (non-zero exit, timeout) return `isError: true` so the model knows something went wrong.

**Example flow:**
```
LLM says: tool_use { name: "exec_shell", input: { command: "ls -la" } }
→ shellTool.execute({ command: "ls -la" }, context)
→ spawns: sh -c "ls -la" in /Users/jtan3/dev/myproject
→ returns: { content: "total 48\ndrwxr-xr-x ...", isError: false }
```

---

## 9. `src/tools/file.ts` — File Operation Tools

**Four tools in one file:**

### `read_file`
- Approval: `None` (safe, read-only)
- Resolves path → checks file exists → `readFileSync` → returns contents

### `write_file`
- Approval: `WhenDangerous`
- Creates parent directories (`mkdirSync recursive`) → writes content
- Used for creating brand-new files

### `edit_file`
- Approval: `WhenDangerous`
- Reads current content → finds `old_string` → verifies it appears exactly once → replaces → writes back
- **Why exactly once?** If the string appears 0 times, it's not found. If >1 times, the edit is ambiguous — the model needs to provide more context to make it unique.

### `list_dir`
- Approval: `None` (safe, read-only)
- Reads directory entries → appends `/` suffix to directories → returns as newline-separated list

---

## 10. `src/tools/search.ts` — Grep/Search Tool

**Purpose:** Recursive regex search across workspace files (like `grep -r` or `ripgrep`).

**How it works:**
1. `walkFiles()` — A generator that recursively yields all file paths, skipping: `node_modules`, `.git`, `dist`, `build`, etc. Also skips files >10MB.
2. For each file, reads content, splits into lines, tests each line against the regex
3. Collects up to 100 matches with file path, line number, and line content

**The `include` parameter** acts as a simple extension filter: `["*.ts", "*.js"]` only searches TypeScript and JavaScript files.

---

## 11. `src/core/engine.ts` — The Agent Loop (The Brain)

**This is the most important file.** It orchestrates the entire conversation.

### The Turn Loop

When the user sends a message, here's what happens:

```
processUserMessage("fix the bug in parser.ts")
│
├─ 1. Add user message to this.messages[]
│
├─ 2. LOOP (up to maxTurns=50):
│   │
│   ├─ 3. Call streamChat() with full message history + tools
│   │      → LLM streams back text and/or tool calls
│   │
│   ├─ 4. Add assistant response to this.messages[]
│   │
│   ├─ 5. If NO tool calls → done, return (model just responded with text)
│   │
│   ├─ 6. If tool calls exist:
│   │   ├─ For each tool call:
│   │   │   ├─ Check approval (if agent mode)
│   │   │   ├─ Execute the tool
│   │   │   ├─ Add tool result to this.messages[]
│   │   │   └─ Notify callbacks (onToolStart, onToolResult)
│   │   │
│   │   └─ Go back to step 3 (loop again — model sees tool results)
│   │
│   └─ (loop continues until model responds without tool calls)
│
└─ Return
```

**Why the loop?** The model often needs multiple steps:
1. "Let me read the file" → calls `read_file`
2. Sees the content → "I see the bug, let me fix it" → calls `edit_file`
3. "Let me verify it works" → calls `exec_shell` with a test command
4. "Done, here's what I fixed" → returns text (no tools = loop ends)

### Modes

- **plan** — `toApiTools()` returns `[]` (empty). The model has no tools, can only chat.
- **agent** — Tools are available but `onApprovalNeeded` is called for dangerous ones. User sees a `[y/N]` prompt.
- **yolo** — Tools are available and all execute immediately without asking.

### Key Design

- **`this.messages`** — The full conversation history. Grows with every turn. This is what gets sent to the API each time (the model has no memory — it sees the entire history every call).
- **Callbacks** — The engine doesn't know about the UI. It just fires callbacks (`onToken`, `onToolStart`, etc.) and the caller decides how to display them.

---

## 12. `src/index.ts` — Entry Point & REPL

**Purpose:** Wire everything together — parse CLI args, create the engine, run the interaction loop.

### Startup flow:
```
main()
├─ Parse CLI flags (commander)
├─ loadConfig() with overrides from CLI
├─ Create Engine with config + mode
├─ If --prompt flag: run one-shot, print result, exit
└─ Otherwise: start REPL
```

### The REPL:
```
askQuestion() ← recursive
├─ Display "you> " prompt
├─ Wait for user input
├─ If starts with "/" → handleCommand (mode switch, help, exit)
├─ Otherwise → engine.processUserMessage(input, callbacks)
│   └─ Callbacks print tokens, tool calls, errors in real-time
└─ Call askQuestion() again (loop)
```

### Callbacks wired to console output:
| Callback | Display |
|----------|---------|
| `onToken` | Print raw text (streams character by character) |
| `onThinking` | Print in dim/gray (model's chain-of-thought) |
| `onToolStart` | Yellow `[tool] exec_shell: ls -la` |
| `onToolResult` | Gray (success) or red (error) preview |
| `onApprovalNeeded` | Yellow prompt, waits for `y/N` |
| `onError` | Red error message |

---

## How Data Flows End-to-End

Here's a complete example — user asks "what files are in this project?":

```
1. User types: "what files are in this project?"

2. index.ts → engine.processUserMessage("what files are in this project?", callbacks)

3. engine.ts adds to messages: { role: "user", content: [{ type: "text", text: "what files..." }] }

4. engine.ts → client.streamChat(messages, tools, callbacks)
   → POST http://localhost:1234/v1/chat/completions
   → Body: { model: "deepseek-r1-distill-qwen-32b", messages: [...], tools: [...], stream: true }

5. client/index.ts reads SSE stream:
   → delta.content = "Let me list" → callbacks.onToken("Let me list") → printed to terminal
   → delta.tool_calls[0] = { id: "call_1", function: { name: "list_dir", arguments: '{"path":"."}' } }
   → callbacks.onToolCall({ id: "call_1", name: "list_dir", arguments: { path: "." } })

6. engine.ts receives tool call:
   → Checks approval: list_dir has ApprovalRequirement.None → skip approval
   → callbacks.onToolStart("list_dir", { path: "." })
   → registry.execute("list_dir", { path: "." }, toolContext)

7. tools/file.ts listDirTool.execute():
   → resolvePath("/Users/jtan3/dev/myproject", ".") → "/Users/jtan3/dev/myproject"
   → readdirSync → ["src/", "package.json", "tsconfig.json", ...]
   → returns { content: "src/\npackage.json\ntsconfig.json\n...", isError: false }

8. engine.ts adds to messages: { role: "tool", content: [{ type: "tool_result", tool_use_id: "call_1", content: "src/\n..." }] }

9. engine.ts loops → calls streamChat again with updated messages (now includes tool result)

10. LLM sees the directory listing → responds with text: "Here are the files in your project: ..."
    → No tool calls this time → loop ends

11. engine.ts → callbacks.onTurnComplete()
    → REPL shows "you> " again
```

---

## Dependency Graph

```
index.ts
├── config/index.ts          (pure, no deps)
├── core/engine.ts
│   ├── config/index.ts
│   ├── client/index.ts
│   │   ├── config/index.ts
│   │   └── models/index.ts
│   ├── models/index.ts
│   └── tools/registry.ts
│       ├── models/index.ts
│       ├── tools/spec.ts    (pure, no deps)
│       ├── tools/shell.ts
│       │   └── tools/spec.ts
│       ├── tools/file.ts
│       │   └── tools/spec.ts
│       └── tools/search.ts
│           └── tools/spec.ts
└── models/index.ts
```

Everything flows inward: `index.ts` → `engine` → `client` + `tools`. No circular dependencies. The `models/` and `tools/spec.ts` are leaf nodes that everything else depends on.

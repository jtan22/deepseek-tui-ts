# Architecture Guide — Phase 2: Ink TUI

Detailed explanation of the Ink-based terminal UI that replaces the readline REPL.

---

## Project Structure (Phase 2 additions)

```
DeepSeek-TUI-TS/
├── package.json              ← added ink, react, marked, marked-terminal deps
├── tsconfig.json             ← added jsx: "react-jsx", bumped lib to ES2023
├── ROADMAP.md
└── src/
    ├── index.ts              ← updated: routes to Ink TUI by default
    ├── config/index.ts
    ├── models/index.ts
    ├── client/index.ts
    ├── core/engine.ts
    ├── tools/...
    └── tui/                  ← NEW: entire directory
        ├── index.tsx         ← entry point: startTui()
        ├── App.tsx           ← root component, state management
        ├── Transcript.tsx    ← message history display
        ├── InputArea.tsx     ← text input with cursor
        ├── StatusBar.tsx     ← mode indicator, token count
        ├── ToolCallView.tsx  ← collapsible tool call display
        ├── ApprovalPrompt.tsx← inline y/n approval dialog
        ├── Markdown.tsx      ← terminal markdown rendering
        ├── types.ts          ← shared TUI state types
        └── vendor.d.ts       ← type declarations for untyped deps
```

---

## Design Decisions

### Why Ink?

Ink is a React renderer for the terminal. It lets us:
- Compose UI from components (like React on the web)
- Use hooks (`useState`, `useInput`) for state management
- Re-render efficiently when state changes (only redraws what changed)
- Keep the familiar React mental model

The alternative was raw ANSI escape codes or blessed/neo-blessed — both are lower-level and harder to maintain.

### Why keep the readline REPL?

Available via `--no-tui`. Useful for:
- Piped input (`echo "hello" | deepseek --no-tui -p "..."`)
- Environments where Ink doesn't render well (some CI, screen readers)
- Debugging without the full TUI overhead

### Separation of concerns

The Engine doesn't know about Ink. It fires callbacks (`onToken`, `onToolStart`, etc.) and the TUI subscribes via React state updates. This means:
- The Engine is testable without a terminal
- We could swap Ink for another renderer without touching the core
- One-shot mode (`-p`) still works with plain console callbacks

---

## 1. `src/tui/types.ts` — Shared State Types

Defines the data structures that flow between TUI components.

```typescript
TranscriptEntry {
  id: string          // UUID, used as React key
  type: "user" | "assistant" | "tool" | "system"
  content: string     // The text to display
  timestamp: number   // Date.now() at creation
}

ToolCallEntry {
  id: string
  name: string        // e.g. "exec_shell"
  input: Record       // The arguments passed to the tool
  result?: string     // Filled in when tool completes
  isError?: boolean
  collapsed: boolean  // Whether output is hidden
}

ApprovalRequest {
  toolName: string
  input: Record
  resolve: (approved: boolean) => void  // Resolves the Engine's Promise
}

AppState {
  mode, isStreaming, streamBuffer, transcript[], toolCalls[], pendingApproval, scrollOffset
}
```

**Why `resolve` is on `ApprovalRequest`:** The Engine's `onApprovalNeeded` returns a `Promise<boolean>`. We capture the resolver and store it in state. When the user presses `y` or `n` in the `ApprovalPrompt` component, we call `resolve(true/false)` which unblocks the Engine.

---

## 2. `src/tui/App.tsx` — Root Component & State

**This is the TUI equivalent of `core/engine.ts` — the orchestrator.**

### State:
| State variable | Purpose |
|---|---|
| `currentMode` | "plan" / "agent" / "yolo" — synced with Engine |
| `isStreaming` | True while Engine is processing (disables input) |
| `streamBuffer` | Accumulates tokens as they arrive (live display) |
| `transcript` | Array of finalized messages |
| `toolCalls` | Current turn's tool calls (with live results) |
| `pendingApproval` | Non-null when waiting for user y/n |
| `tokenCount` | Total tokens from last API response |

### How a message flows through state:

```
1. User types "explain this code" → InputArea calls handleSubmit()

2. handleSubmit():
   ├─ Adds { type: "user", content: "explain this code" } to transcript
   ├─ Sets isStreaming = true
   ├─ Clears streamBuffer and toolCalls
   └─ Calls engine.processUserMessage() with callbacks

3. During streaming:
   ├─ onToken → appends to streamBuffer (renders live via Markdown component)
   ├─ onToolStart → adds entry to toolCalls[] (shows spinner)
   ├─ onToolResult → updates matching entry with result, collapses it
   ├─ onApprovalNeeded → sets pendingApproval (shows ApprovalPrompt)
   └─ onUsage → updates tokenCount in StatusBar

4. onTurnComplete:
   ├─ Sets isStreaming = false
   ├─ Moves streamBuffer content into transcript as { type: "assistant" }
   └─ Clears streamBuffer (input re-enables)
```

### Slash commands:

Handled in `handleCommand()` — same commands as Phase 1 but rendered as transcript entries instead of `console.log`:
- `/mode <plan|agent|yolo>` — changes Engine mode, shows system message
- `/clear` — empties transcript and toolCalls
- `/help` — shows help as a system message
- `/exit`, `/quit`, `/q` — calls Ink's `exit()`

### Keyboard shortcuts:

- `Ctrl+C` while streaming → `engine.cancel()` (aborts HTTP request)
- `Ctrl+C` while idle → exits the app
- `Ctrl+U` in input → clears the current input line

---

## 3. `src/tui/Transcript.tsx` — Message Display

Renders the conversation history as a vertical list.

**Layout:**
```
you>
  what files are here?

deepseek>
  Let me check the directory structure.

[v] list_dir: {"path":"."}         ← ToolCallView (collapsed)

deepseek>
  Here are the files: ...          ← Markdown-rendered

  ~~streaming text here~~          ← Live stream buffer (only during streaming)
```

**Role colors:**
- `user` → green
- `assistant` → cyan (content rendered through Markdown component)
- `system` → blue
- `tool` → gray

---

## 4. `src/tui/InputArea.tsx` — Text Input

A custom text input component since Ink's built-in `TextInput` from `@inkjs/ui` has limitations with our use case.

**Features:**
- Character-by-character input via `useInput`
- Backspace/delete support
- `Ctrl+U` to clear line
- Submit on Enter (only if non-empty)
- Disabled state during streaming (ignores all input)
- Visual cursor (`_`) indicator

**Why custom instead of `@inkjs/ui TextInput`?** We need tighter control over when input is active (disabled during streaming/approval) and custom key bindings.

---

## 5. `src/tui/StatusBar.tsx` — Status Display

A single-line bar showing current state:

```
┌──────────────────────────────────────────────────────────────┐
│ AGENT  streaming...        1234 tokens | Ctrl+C: cancel | /help │
└──────────────────────────────────────────────────────────────┘
```

**Mode colors:**
- `YOLO` → red (dangerous)
- `AGENT` → green (safe, approval-gated)
- `PLAN` → blue (read-only)

Shows "streaming..." animation while the Engine is active.

---

## 6. `src/tui/ToolCallView.tsx` — Tool Call Display

Shows each tool invocation with status and collapsible output.

**States:**
```
[...] exec_shell: ls -la              ← Running (yellow dots)
[v]   exec_shell: ls -la              ← Success (green checkmark, collapsed)
[x]   read_file: /nonexistent         ← Error (red x, output shown in red)
```

**Collapsing:** Tool results auto-collapse on completion (so the transcript stays compact). The `onToggle` callback is wired for future expansion (click/keyboard to expand).

**Summary line:** For `exec_shell`, shows the command. For other tools, shows truncated JSON input (80 chars max).

---

## 7. `src/tui/ApprovalPrompt.tsx` — Inline Approval

When the Engine needs approval (agent mode + dangerous tool), this component renders:

```
┌─ Tool approval required ─────────────────────────┐
│ exec_shell: {"command":"rm -rf dist"}             │
│ Allow? (y)es / (n)o                               │
└───────────────────────────────────────────────────┘
```

**Key handling:**
- `y` / `Y` → resolves the Engine's Promise with `true`
- `n` / `N` / `Escape` → resolves with `false`

**Important:** While this is shown, `InputArea` is disabled (`disabled={!!pendingApproval}`). Only the approval prompt captures keystrokes via its own `useInput`.

---

## 8. `src/tui/Markdown.tsx` — Terminal Markdown Rendering

Uses `marked` (the parser) + `marked-terminal` (the renderer) to convert markdown to ANSI-colored terminal output.

**What it renders:**
- **Bold** → terminal bold
- *Italic* → terminal italic
- `code` → highlighted inline
- ```code blocks``` → syntax-highlighted blocks
- Headers → bold + colored
- Lists → indented with bullets
- Links → shown with URL

**Called synchronously** (`{ async: false }`) since Ink components are synchronous. The trailing newline is stripped to avoid extra spacing.

---

## 9. `src/tui/index.tsx` — TUI Entry Point

```typescript
export function startTui(engine: Engine, mode: AgentMode): void {
  render(<App engine={engine} mode={mode} />);
}
```

Single function that mounts the Ink app. Called from `src/index.ts` when running in interactive mode (the default).

---

## 10. `src/index.ts` — Updated Entry Point

**Changes from Phase 1:**
- Added `import { startTui }` from the new TUI module
- Added `--no-tui` flag for fallback to readline REPL
- Default interactive mode now calls `startTui(engine, mode)` instead of `runRepl()`
- Version bumped to `0.2.0`

**Routing logic:**
```
main()
├─ If --prompt flag → one-shot mode (unchanged, uses console callbacks)
├─ If --no-tui flag → old readline REPL (preserved for compatibility)
└─ Otherwise → startTui() (new default)
```

---

## How Data Flows: TUI Edition

Complete example — user asks "list files" in agent mode:

```
1. User types "list files" in InputArea → presses Enter

2. App.handleSubmit("list files"):
   ├─ transcript += { type: "user", content: "list files" }
   ├─ isStreaming = true
   └─ engine.processUserMessage("list files", callbacks)

3. Engine sends to API → stream starts:
   ├─ onToken("Let me ") → streamBuffer = "Let me "
   ├─ onToken("check") → streamBuffer = "Let me check"
   │   (Transcript component shows live Markdown of streamBuffer)
   └─ Tool call detected: list_dir

4. Engine evaluates tool:
   ├─ list_dir.approvalRequirement = "none" → skip approval
   ├─ onToolStart("list_dir", { path: "." })
   │   → toolCalls += { name: "list_dir", collapsed: false }
   │   (ToolCallView renders: [...] list_dir: {"path":"."})
   ├─ Execute tool → result = "src/\npackage.json\n..."
   └─ onToolResult("list_dir", result, false)
       → toolCalls[0].result = "src/\n...", collapsed = true
       (ToolCallView renders: [v] list_dir: {"path":"."})

5. Engine loops → API sees tool result → streams final response:
   ├─ onToken("Here are") → streamBuffer continues building
   └─ No more tool calls

6. onTurnComplete():
   ├─ isStreaming = false
   ├─ transcript += { type: "assistant", content: streamBuffer }
   ├─ streamBuffer = ""
   └─ InputArea re-enables, cursor appears
```

---

## Dependency Graph (Phase 2)

```
src/index.ts
├── config/index.ts
├── core/engine.ts
│   ├── client/index.ts
│   ├── models/index.ts
│   └── tools/registry.ts → tools/*.ts
└── tui/index.tsx              ← NEW
    └── tui/App.tsx
        ├── tui/Transcript.tsx
        │   ├── tui/Markdown.tsx
        │   └── tui/ToolCallView.tsx
        ├── tui/InputArea.tsx
        ├── tui/StatusBar.tsx
        ├── tui/ApprovalPrompt.tsx
        └── tui/types.ts
```

The `tui/` directory depends on `core/engine.ts` (for the Engine class and types) but nothing in `core/` or `tools/` depends on `tui/`. The TUI is a pure presentation layer.

---

## New Dependencies

| Package | Purpose |
|---------|---------|
| `ink` | React renderer for terminals — manages layout, re-rendering, input |
| `react` | Component model, hooks (useState, useCallback, useInput) |
| `@inkjs/ui` | Declared but not heavily used — future TextInput/Select widgets |
| `marked` | Markdown parser — converts MD AST to tokens |
| `marked-terminal` | Marked renderer that outputs ANSI escape codes |
| `@types/react` | TypeScript definitions for React (dev only) |

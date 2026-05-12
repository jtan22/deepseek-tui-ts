# DeepSeek-TUI-TS Implementation Roadmap

TypeScript port of [DeepSeek-TUI](../DeepSeek-TUI/) (Rust).

## Phase 1: Core Agent Loop (DONE)

The foundation that everything else builds on.

- [x] Project scaffolding (package.json, tsconfig, deps)
- [x] Type definitions — Message, Tool, StreamEvent, ContentBlock
- [x] Config loading — env vars, ~/.deepseek/config.json, CLI flags
- [x] LM Studio / OpenAI-compatible streaming client (SSE)
- [x] Tool system — ToolSpec interface, ToolContext, ToolRegistry
- [x] Built-in tools: exec_shell, read_file, write_file, edit_file, list_dir, grep_files
- [x] Engine — agent turn loop with tool dispatch and approval gating
- [x] CLI entry point with readline REPL
- [x] Three agent modes: plan (read-only), agent (approval-gated), yolo (auto-approve)

## Phase 2: Ink TUI (DONE)

Replace the readline REPL with a React-based terminal UI using Ink.

- [x] Ink app shell with layout (input area, transcript, status bar)
- [x] Streaming token display (character-by-character)
- [x] Markdown rendering in terminal
- [x] Tool call display with collapsible output
- [x] Approval prompt as inline component
- [x] Keyboard shortcuts (Ctrl+C cancel, Esc, etc.)
- [x] Command palette (/slash commands)
- [x] Scrollable transcript with mouse support

## Phase 3: Session Persistence

- [ ] SQLite storage (better-sqlite3 or drizzle)
- [ ] Save/load conversation history
- [ ] Session listing and resume (`--resume`, `--continue`)
- [ ] Session search by title/content

## Phase 4: Context Management

- [ ] Token counting (tiktoken or approximation)
- [ ] Compaction — summarize old messages when approaching context limit
- [ ] System prompt assembly from layers (base + mode + project context)
- [ ] Project context loading (AGENTS.md, .deepseek/ config)
- [ ] Working set / file context tracking

## Phase 5: More Tools

- [ ] git tools (status, diff, commit, log)
- [ ] github tool (PR create, issue read)
- [ ] web_search / fetch_url
- [ ] apply_patch (unified diff)
- [ ] todo / plan tools
- [ ] test_runner (detect and run project tests)
- [ ] file_search (glob patterns)

## Phase 6: Sub-agents

- [ ] Sub-agent spawning (background tasks)
- [ ] Filtered toolset per sub-agent
- [ ] Agent result retrieval and status polling
- [ ] Mailbox system for inter-agent communication
- [ ] Concurrency limits (maxSubagents)

## Phase 7: Safety & Sandbox

- [ ] Command safety analysis (detect destructive commands)
- [ ] Execution policy engine (allowlists, denylists)
- [ ] Path validation (prevent workspace escape)
- [ ] Network policy (restrict outbound from tools)
- [ ] macOS seatbelt / Linux seccomp integration (optional)

## Phase 8: MCP Support

- [ ] MCP client (stdio transport)
- [ ] MCP server discovery and config
- [ ] Dynamic tool registration from MCP servers
- [ ] MCP resource reading

## Phase 9: LSP Integration

- [ ] LSP client for post-edit diagnostics
- [ ] Auto-feed type errors back into conversation
- [ ] Multi-language LSP registry (TypeScript, Python, Rust, Go)

## Phase 10: Advanced Features

- [ ] Hooks system (pre/post tool execution hooks)
- [ ] Cost tracking and pricing display
- [ ] Cycle management (long session archival)
- [ ] Workspace snapshots (side-git)
- [ ] Skills system (loadable skill packs)
- [ ] Localization / i18n

---

## Architecture Mapping (Rust → TypeScript)

| Rust (crates/tui/src/) | TypeScript (src/) | Notes |
|---|---|---|
| main.rs | index.ts | Entry point, CLI parsing |
| config.rs | config/index.ts | Config loading |
| models.rs | models/index.ts | API types |
| client.rs | client/index.ts | HTTP streaming client |
| core/engine.rs | core/engine.ts | Agent loop |
| tools/spec.rs | tools/spec.ts | Tool interface |
| tools/registry.rs | tools/registry.ts | Tool registry |
| tools/shell.rs | tools/shell.ts | Shell execution |
| tools/file.rs | tools/file.ts | File operations |
| tools/search.rs | tools/search.ts | Grep/search |
| tui/app.rs | tui/ (Phase 2) | Ink components |
| core/session.rs | (Phase 3) | SQLite persistence |
| compaction.rs | (Phase 4) | Context management |
| tools/subagent/ | (Phase 6) | Background agents |
| sandbox/ | (Phase 7) | Command sandboxing |
| mcp.rs | (Phase 8) | MCP protocol |
| lsp/ | (Phase 9) | LSP diagnostics |

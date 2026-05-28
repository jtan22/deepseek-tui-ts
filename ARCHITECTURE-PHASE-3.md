# Architecture: Phase 3 — Session Persistence

## Overview

Phase 3 adds SQLite-backed session persistence so conversations survive across restarts. Users can resume previous sessions, list history, search by content, and rename sessions.

## New Files

### `src/session/index.ts` — SessionStore

The core persistence layer. Uses `better-sqlite3` for synchronous, zero-dependency SQLite access.

**Key classes/interfaces:**
- `SessionStore` — manages the SQLite database, provides CRUD operations
- `Session` — metadata about a conversation (id, title, mode, workspace, timestamps, message count)
- `SessionDetail` — extends Session with the full message array

**Database location:** `~/.deepseek/sessions.db` (created automatically)

**Schema:**
```sql
sessions (
  id TEXT PRIMARY KEY,           -- UUID v4
  title TEXT NOT NULL,           -- auto-generated or user-set
  mode TEXT NOT NULL,            -- plan | agent | yolo
  workspace TEXT NOT NULL,       -- absolute path
  model TEXT NOT NULL,           -- model name at session creation
  created_at INTEGER NOT NULL,   -- epoch ms
  updated_at INTEGER NOT NULL    -- epoch ms, updated on each message
)

messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL,      -- FK → sessions.id
  role TEXT NOT NULL,            -- system | user | assistant | tool
  content TEXT NOT NULL,         -- JSON-serialized ContentBlock[]
  created_at INTEGER NOT NULL    -- epoch ms
)
```

**Design decisions:**
- WAL mode for concurrent read performance
- Messages stored as JSON blobs (preserves ContentBlock structure exactly)
- Transactions used for bulk inserts (saveMessages)
- Foreign key cascade for clean deletion

## Modified Files

### `src/core/engine.ts`

Added optional session persistence to the Engine:
- `EngineConfig` gains optional `sessionStore` and `sessionId` fields
- Engine stores ref to SessionStore and auto-persists each message as it's appended
- New methods: `loadSession(id)`, `getSessionId()`, `setSessionId(id)`
- Private `persistMessage()` helper — no-ops if store/id not set

### `src/index.ts`

CLI entry point now:
- Instantiates `SessionStore` on startup
- Supports `--resume [id]` and `--continue` flags
- Creates a new session if not resuming
- Passes sessionStore to both REPL and TUI paths
- New slash commands in REPL: `/sessions`, `/resume`, `/search`, `/title`

### `src/tui/index.tsx`

Updated `startTui()` to accept and forward `sessionStore`.

### `src/tui/App.tsx`

Updated `AppProps` to include `sessionStore`. Added TUI slash commands:
- `/sessions` — list recent sessions with message counts
- `/resume <id>` — switch to a different session (prefix match on ID)
- `/search <query>` — full-text search across session titles and message content
- `/title <text>` — rename the current session

### `tsconfig.json`

Updated for Phase 2+3 compatibility:
- Target bumped to ES2023 (for `findLastIndex`)
- Module/moduleResolution set to NodeNext (ESM)
- JSX set to react-jsx (for Ink components)
- rootDir scoped to `src/`

## Data Flow

```
User input → Engine.processUserMessage()
  → message pushed to this.messages[]
  → persistMessage() → SessionStore.saveMessage() → SQLite INSERT
  → LLM streaming → assistant message → persistMessage()
  → tool execution → tool result message → persistMessage()

On resume:
  --resume flag → SessionStore.getSession(id)
  → Engine.loadSession() → restores this.messages[] from DB
  → conversation continues with full history in context
```

## CLI Usage

```bash
# Start new session (default)
deepseek

# Resume most recent session in current workspace
deepseek --resume
deepseek --continue

# Resume specific session by ID
deepseek --resume abc12345-...

# In-session commands
/sessions              # list recent
/resume abc12345       # switch (prefix match)
/search "database"     # search by content
/title "Fixing auth"   # rename current session
```

## Dependencies Added

- `better-sqlite3` — synchronous SQLite3 binding for Node.js
- `@types/better-sqlite3` — TypeScript type definitions (devDep)

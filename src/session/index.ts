import Database from "better-sqlite3";
import { join } from "path";
import { homedir } from "os";
import { mkdirSync, existsSync } from "fs";
import { v4 as uuid } from "uuid";
import type { Message } from "../models/index.js";
import type { AgentMode } from "../core/engine.js";

export interface Session {
  id: string;
  title: string;
  mode: AgentMode;
  workspace: string;
  model: string;
  createdAt: number;
  updatedAt: number;
  messageCount: number;
}

export interface SessionDetail extends Session {
  messages: Message[];
}

export class SessionStore {
  private db: Database.Database;

  constructor(dbPath?: string) {
    const dir = dbPath
      ? dbPath.replace(/\/[^/]+$/, "")
      : join(homedir(), ".deepseek");

    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true });
    }

    const fullPath = dbPath ?? join(dir, "sessions.db");
    this.db = new Database(fullPath);
    this.db.pragma("journal_mode = WAL");
    this.migrate();
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        mode TEXT NOT NULL DEFAULT 'agent',
        workspace TEXT NOT NULL,
        model TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id TEXT NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_messages_session ON messages(session_id);
      CREATE INDEX IF NOT EXISTS idx_sessions_updated ON sessions(updated_at DESC);
    `);
  }

  createSession(opts: {
    title?: string;
    mode: AgentMode;
    workspace: string;
    model: string;
  }): Session {
    const id = uuid();
    const now = Date.now();
    const title = opts.title || `Session ${new Date(now).toLocaleString()}`;

    this.db
      .prepare(
        `INSERT INTO sessions (id, title, mode, workspace, model, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(id, title, opts.mode, opts.workspace, opts.model, now, now);

    return {
      id,
      title,
      mode: opts.mode as AgentMode,
      workspace: opts.workspace,
      model: opts.model,
      createdAt: now,
      updatedAt: now,
      messageCount: 0,
    };
  }

  saveMessage(sessionId: string, message: Message): void {
    const now = Date.now();
    const content = JSON.stringify(message.content);

    this.db
      .prepare(
        `INSERT INTO messages (session_id, role, content, created_at)
         VALUES (?, ?, ?, ?)`
      )
      .run(sessionId, message.role, content, now);

    this.db
      .prepare(`UPDATE sessions SET updated_at = ? WHERE id = ?`)
      .run(now, sessionId);
  }

  saveMessages(sessionId: string, messages: Message[]): void {
    const now = Date.now();
    const insert = this.db.prepare(
      `INSERT INTO messages (session_id, role, content, created_at)
       VALUES (?, ?, ?, ?)`
    );

    const saveAll = this.db.transaction(() => {
      for (const msg of messages) {
        insert.run(sessionId, msg.role, JSON.stringify(msg.content), now);
      }
      this.db
        .prepare(`UPDATE sessions SET updated_at = ? WHERE id = ?`)
        .run(now, sessionId);
    });

    saveAll();
  }

  getSession(sessionId: string): SessionDetail | null {
    const row = this.db
      .prepare(
        `SELECT s.*, COUNT(m.id) as message_count
         FROM sessions s
         LEFT JOIN messages m ON m.session_id = s.id
         WHERE s.id = ?
         GROUP BY s.id`
      )
      .get(sessionId) as SessionRow | undefined;

    if (!row) return null;

    const messages = this.getMessages(sessionId);

    return {
      id: row.id,
      title: row.title,
      mode: row.mode as AgentMode,
      workspace: row.workspace,
      model: row.model,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      messageCount: row.message_count,
      messages,
    };
  }

  getMessages(sessionId: string): Message[] {
    const rows = this.db
      .prepare(
        `SELECT role, content FROM messages WHERE session_id = ? ORDER BY id ASC`
      )
      .all(sessionId) as MessageRow[];

    return rows.map((row) => ({
      role: row.role as Message["role"],
      content: JSON.parse(row.content),
    }));
  }

  listSessions(opts?: {
    limit?: number;
    workspace?: string;
  }): Session[] {
    let query = `
      SELECT s.*, COUNT(m.id) as message_count
      FROM sessions s
      LEFT JOIN messages m ON m.session_id = s.id
    `;
    const params: unknown[] = [];

    if (opts?.workspace) {
      query += ` WHERE s.workspace = ?`;
      params.push(opts.workspace);
    }

    query += ` GROUP BY s.id ORDER BY s.updated_at DESC`;

    if (opts?.limit) {
      query += ` LIMIT ?`;
      params.push(opts.limit);
    }

    const rows = this.db.prepare(query).all(...params) as SessionRow[];

    return rows.map((row) => ({
      id: row.id,
      title: row.title,
      mode: row.mode as AgentMode,
      workspace: row.workspace,
      model: row.model,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      messageCount: row.message_count,
    }));
  }

  searchSessions(query: string): Session[] {
    const rows = this.db
      .prepare(
        `SELECT DISTINCT s.*, COUNT(m.id) as message_count
         FROM sessions s
         LEFT JOIN messages m ON m.session_id = s.id
         WHERE s.title LIKE ?
            OR s.id IN (
              SELECT DISTINCT session_id FROM messages
              WHERE content LIKE ?
            )
         GROUP BY s.id
         ORDER BY s.updated_at DESC
         LIMIT 20`
      )
      .all(`%${query}%`, `%${query}%`) as SessionRow[];

    return rows.map((row) => ({
      id: row.id,
      title: row.title,
      mode: row.mode as AgentMode,
      workspace: row.workspace,
      model: row.model,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      messageCount: row.message_count,
    }));
  }

  updateTitle(sessionId: string, title: string): void {
    this.db
      .prepare(`UPDATE sessions SET title = ?, updated_at = ? WHERE id = ?`)
      .run(title, Date.now(), sessionId);
  }

  deleteSession(sessionId: string): void {
    this.db.prepare(`DELETE FROM messages WHERE session_id = ?`).run(sessionId);
    this.db.prepare(`DELETE FROM sessions WHERE id = ?`).run(sessionId);
  }

  getMostRecent(workspace?: string): Session | null {
    let query = `
      SELECT s.*, COUNT(m.id) as message_count
      FROM sessions s
      LEFT JOIN messages m ON m.session_id = s.id
    `;
    const params: unknown[] = [];

    if (workspace) {
      query += ` WHERE s.workspace = ?`;
      params.push(workspace);
    }

    query += ` GROUP BY s.id ORDER BY s.updated_at DESC LIMIT 1`;

    const row = this.db.prepare(query).get(...params) as SessionRow | undefined;
    if (!row) return null;

    return {
      id: row.id,
      title: row.title,
      mode: row.mode as AgentMode,
      workspace: row.workspace,
      model: row.model,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      messageCount: row.message_count,
    };
  }

  close(): void {
    this.db.close();
  }
}

interface SessionRow {
  id: string;
  title: string;
  mode: string;
  workspace: string;
  model: string;
  created_at: number;
  updated_at: number;
  message_count: number;
}

interface MessageRow {
  role: string;
  content: string;
}

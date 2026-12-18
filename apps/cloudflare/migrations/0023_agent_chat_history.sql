-- Multi-turn conversational memory for the Autonomous Telegram LLM System Agent.
CREATE TABLE IF NOT EXISTS agent_chat_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_id TEXT NOT NULL,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_agent_chat_history_chat_id ON agent_chat_history(chat_id, id DESC);

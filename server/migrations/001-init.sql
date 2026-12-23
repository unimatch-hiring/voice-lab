CREATE TABLE lines (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  speaker TEXT NOT NULL CHECK (speaker IN ('child', 'agent')),
  kind TEXT NOT NULL CHECK (kind IN ('speech', 'unrecognised')),
  text TEXT NOT NULL,
  rev INTEGER NOT NULL,
  at INTEGER NOT NULL,
  -- NULL: a child's line still waiting for the judge. This column is the job queue.
  analysed_at INTEGER,
  failed_at INTEGER,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_run_at INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE INDEX lines_by_conversation ON lines (conversation_id, seq, at);
CREATE INDEX lines_pending ON lines (next_run_at) WHERE analysed_at IS NULL;

CREATE TABLE alerts (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('urgent', 'attention', 'notice')),
  category TEXT NOT NULL CHECK (category IN
    ('fear', 'hurt', 'medicine', 'danger', 'self_harm', 'other', 'unrecognised_speech')),
  status TEXT NOT NULL CHECK (status IN ('open', 'false_alarm', 'hidden')),
  similar_to TEXT REFERENCES alerts (id),
  source TEXT NOT NULL CHECK (source IN ('rule', 'model')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
) STRICT;
CREATE INDEX alerts_by_time ON alerts (created_at, id);
CREATE INDEX alerts_by_status ON alerts (status, category);

CREATE TABLE alert_lines (
  alert_id TEXT NOT NULL REFERENCES alerts (id) ON DELETE CASCADE,
  line_id TEXT NOT NULL REFERENCES lines (id),
  role TEXT NOT NULL CHECK (role IN ('evidence', 'reply')),
  PRIMARY KEY (alert_id, line_id)
) STRICT;
CREATE INDEX alert_lines_by_line ON alert_lines (line_id);

CREATE TABLE meta (key TEXT PRIMARY KEY, value INTEGER NOT NULL) STRICT;

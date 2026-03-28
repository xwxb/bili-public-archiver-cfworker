-- Schema for Bilibili Video Archive
CREATE TABLE IF NOT EXISTS video_archive (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    aid INTEGER UNIQUE,
    bvid TEXT UNIQUE,
    title TEXT,
    author TEXT,
    author_mid INTEGER,
    pic TEXT,
    pubdate INTEGER,
    ctime INTEGER,
    desc TEXT,
    source TEXT, -- 'like' or 'coin'
    archived_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    is_deleted BOOLEAN DEFAULT 0, -- 1 if video is deleted/invalid
    data JSON -- Store the full JSON in case we need more fields later
);

-- Index for faster lookup
CREATE INDEX IF NOT EXISTS idx_bvid ON video_archive(bvid);
CREATE INDEX IF NOT EXISTS idx_source ON video_archive(source);

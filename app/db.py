"""SQLite storage for leaderboard scores. Uses only the Python standard library."""

import sqlite3
from datetime import datetime, timezone
from pathlib import Path

DATA_DIR = Path(__file__).resolve().parent.parent / "data"
DB_PATH = DATA_DIR / "arcade.db"


def connect(path=None):
    """Open a connection. A new one per call keeps things simple and thread-safe."""
    conn = sqlite3.connect(path or DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db(path=None):
    """Create the data folder and the scores table if they do not exist yet."""
    if path is None:
        DATA_DIR.mkdir(exist_ok=True)
    with connect(path) as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS scores (
                id         INTEGER PRIMARY KEY AUTOINCREMENT,
                game       TEXT    NOT NULL,
                mode       TEXT    NOT NULL,
                player     TEXT    NOT NULL,
                score      INTEGER NOT NULL,
                level      INTEGER NOT NULL,
                created_at TEXT    NOT NULL
            )
            """
        )
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_scores_board ON scores (game, mode, score DESC)"
        )


def add_score(game, mode, player, score, level, path=None):
    """Save one finished run."""
    stamp = datetime.now(timezone.utc).isoformat(timespec="seconds")
    with connect(path) as conn:
        conn.execute(
            "INSERT INTO scores (game, mode, player, score, level, created_at) VALUES (?, ?, ?, ?, ?, ?)",
            (game, mode, player, score, level, stamp),
        )


def top_scores(game, mode, limit=10, path=None):
    """Best run per player (names are not case sensitive), highest score first."""
    with connect(path) as conn:
        rows = conn.execute(
            """
            SELECT player, MAX(score) AS score, level, created_at
            FROM scores
            WHERE game = ? AND mode = ?
            GROUP BY player COLLATE NOCASE
            ORDER BY score DESC, created_at ASC
            LIMIT ?
            """,
            (game, mode, limit),
        ).fetchall()
    return [dict(r) for r in rows]


def standing(game, mode, player, path=None):
    """Where a player's best score ranks on a board, plus the number of players and the top score."""
    with connect(path) as conn:
        best = conn.execute(
            "SELECT MAX(score) FROM scores WHERE game = ? AND mode = ? AND player = ? COLLATE NOCASE",
            (game, mode, player),
        ).fetchone()[0]
        total, top = conn.execute(
            """
            SELECT COUNT(*), MAX(m) FROM (
                SELECT MAX(score) AS m FROM scores
                WHERE game = ? AND mode = ? GROUP BY player COLLATE NOCASE
            )
            """,
            (game, mode),
        ).fetchone()
        better = conn.execute(
            """
            SELECT COUNT(*) FROM (
                SELECT MAX(score) AS m FROM scores
                WHERE game = ? AND mode = ? GROUP BY player COLLATE NOCASE
            ) WHERE m > ?
            """,
            (game, mode, best or 0),
        ).fetchone()[0]
    return {"best": best or 0, "rank": better + 1, "total": total or 0, "top": top or 0}
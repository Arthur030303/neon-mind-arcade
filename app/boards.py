"""Leaderboard definitions: which games and modes exist, and the highest plausible score for each.

Scores are reported by the browser, so they can be faked. The caps below at least block absurd
values. Real protection (accounts, server-side checks) can come later.
"""

import re

# game -> label, modes (key -> label), max plausible score per mode, max plausible level
BOARDS = {
    "memory-tiles": {
        "label": "Memory Tiles",
        "modes": {"classic": "Classic", "endless": "Endless", "twist": "Twist"},
        "max_score": {"classic": 1900, "endless": 100_000, "twist": 100_000},
        "max_level": {"classic": 15, "endless": 500, "twist": 500},
    },
    "go-no-go": {
        "label": "Go / No-Go",
        "modes": {"standard": "Standard"},
        "max_score": {"standard": 1_000_000},
        "max_level": {"standard": 1000},
    },
    "tower-planner": {
        "label": "Tower Planner",
        "modes": {
            "easy": "Easy",
            "classic": "Normal",
            "hard": "Hard",
            "expert": "Expert",
            "endless": "Endless",
        },
        "max_score": {
            "easy": 3_500,
            "classic": 4_500,
            "hard": 6_200,
            "expert": 7_900,
            "endless": 500_000,
        },
        "max_level": {"easy": 12, "classic": 12, "hard": 12, "expert": 12, "endless": 500},
    },
    "spaced-recall": {
        "label": "Spaced Recall",
        "modes": {"capitals": "World capitals", "elements": "Chemical elements", "spanish": "Spanish words"},
        "max_score": {"capitals": 15_000, "elements": 15_000, "spanish": 15_000},
        "max_level": {"capitals": 10, "elements": 10, "spanish": 10},
    },
    "alt-uses": {
        "label": "Alt Uses",
        "modes": {"quick": "Quick (3 objects)", "classic": "Classic (5 objects)"},
        "max_score": {"quick": 3000, "classic": 5000},
        "max_level": {"quick": 200, "classic": 200},
    },
    "neon-lanes": {
        "label": "Neon Lanes",
        "modes": {"cruise": "Cruise (3 lanes)", "highway": "Highway (5 lanes)"},
        "max_score": {"cruise": 1_500_000, "highway": 1_500_000},
        "max_level": {"cruise": 1000, "highway": 1000},
    },
    "dual-n-back": {
        "label": "Dual N-Back",
        "modes": {"warmup": "Warm-up", "standard": "Standard", "hard": "Hard"},
        "max_score": {"warmup": 3_000_000, "standard": 3_000_000, "hard": 3_000_000},
        "max_level": {"warmup": 1000, "standard": 1000, "hard": 1000},
    },
    "n-back": {
        "label": "N-Back",
        "modes": {"warmup": "Warm-up", "standard": "Standard", "hard": "Hard"},
        "max_score": {"warmup": 1_000_000, "standard": 1_000_000, "hard": 1_000_000},
        "max_level": {"warmup": 100, "standard": 100, "hard": 100},
    },
}

NAME_RE = re.compile(r"^[\w .\-]{1,16}$")


def clean_name(raw):
    """Trim a player name and collapse repeated spaces."""
    return re.sub(r"\s+", " ", str(raw or "")).strip()


def board_label(game, mode):
    """Human-readable board name, for example 'Memory Tiles: Classic'."""
    board = BOARDS[game]
    return f"{board['label']}: {board['modes'][mode]}"


def check_submission(game, mode, player, score, level):
    """Return an error message if the submission is not acceptable, otherwise None."""
    board = BOARDS.get(game)
    if board is None or mode not in board["modes"]:
        return "Unknown game or mode."
    if not NAME_RE.match(player):
        return "Name must be 1-16 characters: letters, numbers, spaces, dots, dashes or underscores."
    if not isinstance(score, int) or score < 0 or score > board["max_score"][mode]:
        return "Score is out of range."
    if not isinstance(level, int) or level < 0 or level > board["max_level"][mode]:
        return "Level is out of range."
    return None
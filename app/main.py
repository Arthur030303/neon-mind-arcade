"""Neon Mind Arcade: FastAPI app entry point."""

import time
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from pydantic import BaseModel

from app import db, ideas
from app.boards import BOARDS, board_label, check_submission, clean_name

BASE = Path(__file__).parent
MIN_SECONDS_BETWEEN_SCORES = 3   # simple per-client rate limit
_last_post = {}


@asynccontextmanager
async def lifespan(_app):
    """Create the database on startup."""
    db.init_db()
    yield


app = FastAPI(title="Neon Mind Arcade", lifespan=lifespan)
app.mount("/static", StaticFiles(directory=BASE / "static"), name="static")
templates = Jinja2Templates(directory=BASE / "templates")


# ---------- Pages ----------
@app.get("/")
def home(request: Request):
    """Render the home page with the game cards."""
    return templates.TemplateResponse(request, "index.html")


@app.get("/style-guide")
def style_guide(request: Request):
    """Render the design system preview page."""
    return templates.TemplateResponse(request, "style-guide.html")


@app.get("/games/memory-tiles")
def memory_tiles(request: Request):
    """Render the Memory Tiles game."""
    return templates.TemplateResponse(request, "memory-tiles.html")


@app.get("/games/go-no-go")
def go_no_go(request: Request):
    """Render the Go / No-Go game."""
    return templates.TemplateResponse(request, "go-no-go.html")


@app.get("/games/tower-planner")
def tower_planner(request: Request):
    """Render the Tower Planner game."""
    return templates.TemplateResponse(request, "tower-planner.html")


@app.get("/games/spaced-recall")
def spaced_recall(request: Request):
    """Render the Spaced Recall game."""
    return templates.TemplateResponse(request, "spaced-recall.html")


@app.get("/games/alt-uses")
def alt_uses(request: Request):
    """Render the Alt Uses game."""
    return templates.TemplateResponse(request, "alt-uses.html")


@app.get("/games/neon-lanes")
def neon_lanes(request: Request):
    """Render the Neon Lanes game."""
    return templates.TemplateResponse(request, "neon-lanes.html")


@app.get("/games/dual-n-back")
def dual_n_back(request: Request):
    """Render the Dual N-Back game."""
    return templates.TemplateResponse(request, "dual-n-back.html")


@app.get("/games/n-back")
def n_back(request: Request):
    """Render the N-Back game."""
    return templates.TemplateResponse(request, "n-back.html")


@app.get("/leaderboard")
def leaderboard(request: Request):
    """Render the leaderboard page."""
    return templates.TemplateResponse(request, "leaderboard.html")


# ---------- Leaderboard API ----------
class ScoreIn(BaseModel):
    """A finished run sent by the browser."""

    game: str
    mode: str
    player: str
    score: int
    level: int


@app.get("/api/boards")
def api_boards():
    """List the games and modes that have a leaderboard."""
    return {
        game: {"label": info["label"], "modes": info["modes"]}
        for game, info in BOARDS.items()
    }


@app.get("/api/scores")
def api_scores(game: str, mode: str, limit: int = 10):
    """Top scores for one board (best run per player)."""
    if game not in BOARDS or mode not in BOARDS[game]["modes"]:
        raise HTTPException(status_code=404, detail="Unknown game or mode.")
    limit = max(1, min(limit, 50))
    return {"scores": db.top_scores(game, mode, limit)}


@app.post("/api/scores")
def api_add_score(item: ScoreIn, request: Request):
    """Save a finished run and return where the player now ranks."""
    client = request.client.host if request.client else "unknown"
    now = time.monotonic()
    if now - _last_post.get(client, 0) < MIN_SECONDS_BETWEEN_SCORES:
        raise HTTPException(status_code=429, detail="Too many scores too quickly.")

    player = clean_name(item.player)
    error = check_submission(item.game, item.mode, player, item.score, item.level)
    if error:
        raise HTTPException(status_code=422, detail=error)

    _last_post[client] = now
    db.add_score(item.game, item.mode, player, item.score, item.level)
    stats = db.standing(item.game, item.mode, player)
    return {
        "board": board_label(item.game, item.mode),
        "rank": stats["rank"],
        "total": stats["total"],
        "top": stats["top"],
        "personal_best": item.score >= stats["best"],
    }


class IdeasIn(BaseModel):
    """The ideas a player wrote for one object in one round."""

    subject: str
    ideas: list[str]


@app.post("/api/ideas")
def api_ideas(payload: IdeasIn, request: Request):
    """Rate how rare each idea is compared with what other players wrote, then remember them."""
    if payload.subject not in ideas.SEEDS:
        raise HTTPException(status_code=422, detail="Unknown object.")
    if len(payload.ideas) > ideas.MAX_IDEAS:
        raise HTTPException(status_code=422, detail="Too many ideas.")

    client = "ideas:" + (request.client.host if request.client else "unknown")
    now = time.monotonic()
    if now - _last_post.get(client, 0) < 5:
        raise HTTPException(status_code=429, detail="Too many rounds too quickly.")
    _last_post[client] = now

    norms = [ideas.normalize(text) for text in payload.ideas]
    counts = db.idea_counts(payload.subject, {n for n in norms if ideas.usable(n)})
    results = [
        {"rarity": ideas.rarity(payload.subject, n, counts.get(n, 0))} for n in norms
    ]
    db.record_ideas(payload.subject, {n for n in norms if ideas.usable(n)})
    return {"results": results}
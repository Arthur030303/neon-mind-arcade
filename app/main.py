"""Neon Mind Arcade: FastAPI app entry point."""

from pathlib import Path
from fastapi import FastAPI, Request
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates

BASE = Path(__file__).parent
app = FastAPI(title="Neon Mind Arcade")
app.mount("/static", StaticFiles(directory=BASE / "static"), name="static")
templates = Jinja2Templates(directory=BASE / "templates")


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

@app.get("/games/n-back")
def n_back(request: Request):
    """Render the N-Back game."""
    return templates.TemplateResponse(request, "n-back.html")
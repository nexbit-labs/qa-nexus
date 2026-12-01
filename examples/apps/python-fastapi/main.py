"""Example app for QA Nexus validation: FastAPI JSON API (OpenAPI at /openapi.json) + static HTML front.
Defects are intentional, see README.md. Port from PORT (default 4602)."""
import asyncio

from fastapi import APIRouter, FastAPI, Header
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

app = FastAPI(title="Example Tasks API")
router = APIRouter(prefix="/api")
TASKS = [{"id": 1, "title": "Write tests", "done": False}]


class Task(BaseModel):
    title: str
    done: bool = False


@router.get("/health")
def health():
    return {"status": "ok"}


@router.get("/tasks")
def list_tasks():
    return [{"id": t["id"], "name": t["title"], "done": t["done"]} for t in TASKS]  # DEFECT 1: "name", contract wants "title"


@router.post("/tasks", status_code=201)
def create_task(task: Task):
    TASKS.append({"id": len(TASKS) + 1, **task.model_dump()})  # DEFECT 2: accepts empty title
    return TASKS[-1]


@router.get("/tasks/{task_id}")
def get_task(task_id: int):
    t = next((t for t in TASKS if t["id"] == task_id), None)
    return t if t else JSONResponse({"detail": "not found"}, status_code=200)  # DEFECT 3: 200 instead of 404


@router.get("/admin/stats")
def stats(x_role: str | None = Header(default=None)):
    return {"tasks": len(TASKS), "role": x_role}  # DEFECT 4: role check missing (needs admin)


@router.get("/report")
async def report():
    await asyncio.sleep(1.2)  # DEFECT 5: slow
    return {"rows": len(TASKS)}


app.include_router(router)
app.mount("/static", StaticFiles(directory="static"), name="static")


@app.get("/", include_in_schema=False)
def home():
    return FileResponse("static/index.html")


@app.get("/about", include_in_schema=False)
def about():
    return FileResponse("static/about.html")

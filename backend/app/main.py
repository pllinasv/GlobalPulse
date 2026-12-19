from fastapi import FastAPI

from app.api.health import router as health_router
from app.api.events import router as events_router
from app.api.reports import router as reports_router

app = FastAPI(title="GlobalPulse API")
app.include_router(health_router, prefix="/api")
app.include_router(events_router, prefix="/api")
app.include_router(reports_router, prefix="/api")


from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from starlette.middleware.sessions import SessionMiddleware

from app.core.config import settings
from app.database.init_db import create_tables
from app.routers import auth,users,lab_report
from app.routers import doctor_finder


@asynccontextmanager
async def lifespan(app: FastAPI):
    create_tables()
    yield


app = FastAPI(
    title=settings.PROJECT_NAME,
    lifespan=lifespan
)


app.add_middleware(
    CORSMiddleware,
    allow_origins=[settings.FRONTEND_URL],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


app.add_middleware(
    SessionMiddleware,
    secret_key=settings.SECRET_KEY,
    same_site="lax",
    https_only=False
)


app.include_router(auth.router)
app.include_router(users.router)
app.include_router(lab_report.router)
app.include_router(doctor_finder.router)

@app.get("/")
def home():
    return {"message": "MedAI server is running"}


@app.get("/health")
def health():
    return {"status": "healthy"}

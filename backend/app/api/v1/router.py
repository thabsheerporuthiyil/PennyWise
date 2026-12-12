"""Version 1 route composition."""

from fastapi import APIRouter

from app.api.v1.endpoints.auth import router as auth_router
from app.api.v1.endpoints.debts import router as debts_router
from app.api.v1.endpoints.exports import router as exports_router
from app.api.v1.endpoints.finance import router as finance_router
from app.api.v1.endpoints.health import router as health_router

router = APIRouter()
router.include_router(health_router)
router.include_router(auth_router)
router.include_router(finance_router)
router.include_router(exports_router)
router.include_router(debts_router)

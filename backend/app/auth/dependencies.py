"""Dependency FastAPI: xác định sinh viên từ cookie phiên và mở scope hồ sơ.

``student_scope`` là dependency async: ContextVar của hồ sơ được đặt trong
context của request, và endpoint đồng bộ (chạy trong threadpool) nhận bản
sao context đó, nên mọi engine đọc ``data_loader`` đều thấy đúng hồ sơ.
"""
from datetime import datetime, timedelta, timezone
from typing import AsyncIterator

from fastapi import Depends, HTTPException, Request
from starlette.concurrency import run_in_threadpool

from app.auth import runtime
from app.auth.service import SlidingWindowLimiter
from app.core.config import SESSION_COOKIE_NAME
from app.services.curriculum_repository import CurriculumNotFoundError
from app.services.data_loader import data_loader

UNAUTHENTICATED = "Bạn cần đăng nhập để tiếp tục."
# Mỗi câu hỏi chat/RAG có thể gọi Gemini (tốn quota) nên giới hạn theo tài khoản.
LLM_WINDOW = timedelta(minutes=1)
LLM_MAX_REQUESTS = 20
LLM_RATE_LIMITED = "Bạn gửi câu hỏi quá nhanh. Vui lòng đợi {seconds} giây rồi thử lại."
WRITE_MAX_REQUESTS = 15
WRITE_RATE_LIMITED = "Bạn thao tác quá nhanh. Vui lòng đợi {seconds} giây rồi thử lại."

llm_limiter = SlidingWindowLimiter(LLM_WINDOW, LLM_MAX_REQUESTS)
write_limiter = SlidingWindowLimiter(LLM_WINDOW, WRITE_MAX_REQUESTS)


async def current_student(request: Request) -> str:
    token = request.cookies.get(SESSION_COOKIE_NAME)
    student_id = await run_in_threadpool(runtime.auth_service.resolve_session, token) if token else None
    if not student_id:
        raise HTTPException(status_code=401, detail=UNAUTHENTICATED)
    return student_id


async def current_admin(student_id: str = Depends(current_student)) -> str:
    user = await run_in_threadpool(runtime.auth_service.get_user, student_id)
    if not user or not user["is_admin"]:
        raise HTTPException(status_code=403, detail="Chức năng này chỉ dành cho quản trị viên.")
    return student_id


def _check_rate_limit(limiter: SlidingWindowLimiter, key: str, template: str) -> None:
    wait = limiter.hit(key, datetime.now(timezone.utc))
    if wait is not None:
        raise HTTPException(
            status_code=429,
            detail=template.format(seconds=wait),
            headers={"Retry-After": str(wait)},
        )


async def llm_rate_limit(student_id: str = Depends(current_student)) -> str:
    _check_rate_limit(llm_limiter, student_id, LLM_RATE_LIMITED)
    return student_id


async def write_rate_limit(student_id: str = Depends(current_student)) -> str:
    _check_rate_limit(write_limiter, student_id, WRITE_RATE_LIMITED)
    return student_id


async def student_scope(student_id: str = Depends(current_student)) -> AsyncIterator[str]:
    try:
        state = await run_in_threadpool(data_loader.load_scope_state, student_id)
    except (FileNotFoundError, CurriculumNotFoundError) as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    token = data_loader.enter_scope(state)
    try:
        yield student_id
    finally:
        data_loader.exit_scope(token)

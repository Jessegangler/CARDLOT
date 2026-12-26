"""How an error reaches the browser: {"detail": "<plain-English reason>"} with a 4xx status."""

from __future__ import annotations

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from sqlalchemy.exc import OperationalError

from .errors import (
    BookkeepingError,
    ChangedMeanwhile,
    NotFound,
    NotSignedIn,
    PasswordNeeded,
    PermissionDenied,
    SomeoneElseNow,
    TooManyTries,
)

HTTP_STATUS_BY_ERROR: list[tuple[type[BookkeepingError], int]] = [
    (NotSignedIn, 401),
    (PermissionDenied, 403),
    (NotFound, 404),
    (ChangedMeanwhile, 409),
    (SomeoneElseNow, 412),
    (PasswordNeeded, 428),
    (TooManyTries, 429),
    (BookkeepingError, 400),
]


def add_error_answers(app: FastAPI) -> None:
    app.add_exception_handler(BookkeepingError, _bookkeeping_error_response)
    app.add_exception_handler(OperationalError, _busy_response)


def _bookkeeping_error_response(_request: Request, error: Exception) -> JSONResponse:
    status = next(code for error_type, code in HTTP_STATUS_BY_ERROR if isinstance(error, error_type))
    return JSONResponse(status_code=status, content={"detail": str(error)})


def _busy_response(_request: Request, error: Exception) -> JSONResponse:
    if "database is locked" not in str(error):
        raise error
    return JSONResponse(
        status_code=503,
        content={"detail": "Someone else is saving something big, such as an import. Nothing was saved. Try again."},
    )

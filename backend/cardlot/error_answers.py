"""How an error reaches the browser: {"detail": "<plain-English reason>"} with a 4xx status. With "ask" too when someone
else can say yes to it."""

from __future__ import annotations

from fastapi import FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy.exc import OperationalError

from .errors import (
    BookkeepingError,
    ChangedMeanwhile,
    NeedsYes,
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
    app.add_exception_handler(RequestValidationError, _malformed_request_response)


def _bookkeeping_error_response(request: Request, error: BookkeepingError) -> JSONResponse:
    request.state.figures_in_error = error.figures  # for visibility.py
    status = next(code for error_type, code in HTTP_STATUS_BY_ERROR if isinstance(error, error_type))
    content = {"detail": str(error)}
    if isinstance(error, NeedsYes):
        content["ask"] = error.ask
    return JSONResponse(status_code=status, content=content)


def _malformed_request_response(_request: Request, error: Exception) -> JSONResponse:
    """FastAPI's own answer, without what was sent: that can be a key or a password (#440)."""
    problems = [{name: value for name, value in problem.items() if name != "input"} for problem in error.errors()]
    return JSONResponse(status_code=422, content={"detail": jsonable_encoder(problems)})


def _busy_response(_request: Request, error: Exception) -> JSONResponse:
    if "database is locked" not in str(error):
        raise error
    return JSONResponse(
        status_code=503,
        content={"detail": "Someone else is saving something big, such as an import. Nothing was saved. Try again."},
    )

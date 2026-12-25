"""The terms, the privacy policy and the other papers (#448): /api/papers/... Reading them needs no sign-in."""

from __future__ import annotations

from datetime import date, datetime

from fastapi import APIRouter
from pydantic import BaseModel

from ..deps import CurrentUser, DbSession
from ..errors import NotFound
from ..services import business, papers

router = APIRouter(prefix="/api/papers", tags=["papers"])


class PaperOut(BaseModel):
    """``counts_from`` is also the version's name."""

    key: str
    title: str
    counts_from: date
    is_draft: bool
    what_changed: str

    @classmethod
    def of(cls, paper: papers.Paper) -> PaperOut:
        return cls(
            key=paper.key,
            title=paper.title,
            counts_from=paper.counts_from,
            is_draft=paper.is_draft,
            what_changed=paper.what_changed,
        )


class PaperTextOut(PaperOut):
    """``versions``: the days of all of them, the newest first, to read an older one."""

    text: str
    versions: list[date]


class AgreementOut(BaseModel):
    paper: str
    version: date
    username: str
    agreed_at: datetime


class AskedOut(BaseModel):
    """``to_agree`` is empty for who doesn't sign for the business."""

    to_agree: list[PaperOut]
    today: date


class AgreeIn(BaseModel):
    """The version of each paper that was on the screen."""

    seen: dict[str, date]


@router.get("")
def list_papers(session: DbSession) -> list[PaperOut]:
    today = business.today(session)
    return [PaperOut.of(papers.current(key, today)) for key in papers.PAPERS]


@router.get("/to-agree")
def papers_to_agree(user: CurrentUser, session: DbSession) -> AskedOut:
    return AskedOut(
        to_agree=[PaperOut.of(paper) for paper in papers.to_agree(session, user)], today=business.today(session)
    )


@router.post("/agree")
def agree(body: AgreeIn, user: CurrentUser, session: DbSession) -> dict[str, bool]:
    papers.agree(session, user, body.seen)
    session.commit()
    return {"agreed": True}


@router.get("/agreements")
def list_agreements(_user: CurrentUser, session: DbSession) -> list[AgreementOut]:
    return [
        AgreementOut(paper=row.paper, version=row.version, username=row.username, agreed_at=row.agreed_at)
        for row in papers.agreements(session)
    ]


@router.get("/{key}")
def read_paper(key: str, session: DbSession, version: date | None = None) -> PaperTextOut:
    """The one that counts today, or the ``version`` asked for."""
    every = papers.versions(key)
    if version is None:
        paper = papers.current(key, business.today(session))
    else:
        paper = next((each for each in every if each.counts_from == version), None)
        if paper is None:
            raise NotFound("There is no such version.")
    return PaperTextOut(
        **PaperOut.of(paper).model_dump(),
        text=paper.text,
        versions=sorted((each.counts_from for each in every), reverse=True),
    )

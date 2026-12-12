from dataclasses import dataclass
from typing import Annotated, Any

from fastapi import Depends, Query
from sqlalchemy import Select, func, select
from sqlalchemy.orm import Session

from app.schemas.common import PageMeta

MAX_PAGE_SIZE = 100


@dataclass
class PageParams:
    page: Annotated[int, Query(ge=1)] = 1
    page_size: Annotated[int, Query(ge=1, le=MAX_PAGE_SIZE)] = 20


Pagination = Annotated[PageParams, Depends()]


def paginate(db: Session, stmt: Select[Any], params: PageParams) -> tuple[list[Any], PageMeta]:
    """Run `stmt` (already filtered and ordered) for one page, plus a total count."""
    total = db.scalar(select(func.count()).select_from(stmt.order_by(None).subquery())) or 0
    rows = db.scalars(
        stmt.limit(params.page_size).offset((params.page - 1) * params.page_size)
    ).all()
    meta = PageMeta.build(page=params.page, page_size=params.page_size, total_items=total)
    return list(rows), meta

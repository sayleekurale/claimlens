from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, StringConstraints


class AskRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    question: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=3, max_length=500)
    ] = Field(examples=["How long is the waiting period for pre-existing conditions?"])


class Citation(BaseModel):
    document_title: str
    page_number: int
    excerpt: str = Field(description="The full text of the retrieved chunk.")
    score: float = Field(description="Cosine similarity between the question and the excerpt.")


class AskResponse(BaseModel):
    answer: str = Field(
        description=(
            "Plain text, not HTML. Markers such as [1] refer to entries of `citations` (1-based)."
        )
    )
    grounded: bool = Field(
        description="False when the documents do not answer the question; citations is empty."
    )
    citations: list[Citation]

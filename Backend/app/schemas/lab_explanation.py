
from pydantic import BaseModel, Field


class LabReportExplanation(BaseModel):

    summary: str = Field(
        description=(
            "A short, simple-language summary of the laboratory "
            "findings based only on the supplied measurements "
            "and their calculated statuses."
        )
    )

    suggestions: list[str] = Field(
        default_factory=list,
        description=(
            "General, cautious next steps based on the actual "
            "laboratory findings. Do not recommend medicines, "
            "dosages, or treatments."
        )
    )


from pydantic import BaseModel, ConfigDict, Field
from datetime import date, datetime

from app.schemas.lab_parameter import LabParameterResponse


class LabReportResponse(BaseModel):
    id: int
    original_filename: str
    file_type: str

    report_type: str | None = None
    report_date: date | None = None

    summary: str | None = None
    suggestions: list[str] | None = None

    processing_status: str
    created_at: datetime

    parameters: list[LabParameterResponse] = Field(default_factory=list)

    model_config = ConfigDict(from_attributes=True)


from pydantic import BaseModel, ConfigDict
from datetime import date, datetime

from app.schemas.lab_parameter import LabParameterResponse


class LabReportResponse(BaseModel):
    id: int
    original_filename: str
    file_type: str

    report_date: date | None = None
    processing_status: str
    created_at: datetime

    parameters: list[LabParameterResponse] = []

    model_config = ConfigDict(from_attributes=True)

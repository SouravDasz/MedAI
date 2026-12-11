
from pydantic import BaseModel, ConfigDict
from decimal import Decimal


class LabParameterResponse(BaseModel):
    id: int
    parameter_name: str
    measured_value: Decimal
    unit: str | None = None

    reference_min: Decimal | None = None
    reference_max: Decimal | None = None
    reference_range_text: str | None = None

    status: str
    extraction_confidence: float | None = None

    model_config = ConfigDict(from_attributes=True)

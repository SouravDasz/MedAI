
from pydantic import BaseModel, Field
from datetime import date


class ExtractedLabParameter(BaseModel):
    parameter_name: str = Field(
        description="Name of the medical laboratory parameter"
    )

    measured_value: float | None = Field(
        default=None,
        description="Extracted numerical measurement. Null if unavailable or unclear."
    )

    unit: str | None = Field(
        default=None,
        description="Unit of measurement exactly as shown in the report"
    )

    reference_min: float | None = Field(
        default=None,
        description="Lower reference limit, if explicitly provided"
    )

    reference_max: float | None = Field(
        default=None,
        description="Upper reference limit, if explicitly provided"
    )

    reference_range_text: str | None = Field(
        default=None,
        description="Original reference range text from the report"
    )

    lab_flag: str | None = Field(
        default=None,
        description="Original laboratory flag, such as H, L, or abnormal"
    )

    source_text: str | None = Field(
        default=None,
        description="Original OCR text supporting this measurement"
    )

    needs_review: bool = Field(
        default=False,
        description="True when the extracted measurement is ambiguous"
    )

    uncertainty_reason: str | None = Field(
        default=None,
        description="Reason why this measurement needs review"
    )


class LabReportExtraction(BaseModel):

    report_date: date | None = None

    report_type: str | None = Field(
        default=None,
        description=(
            "Laboratory report category identified from explicit "
            "evidence, such as CBC, lipid_profile, thyroid, "
            "lft, kft, glucose, urine_routine, or other. "
            "Return null if the type cannot be identified."
        )
    )

    parameters: list[ExtractedLabParameter] = Field(
        default_factory=list,
        description="All laboratory measurements extracted from the report"
    )

    observations: list[str] = Field(
        default_factory=list,
        description="Comments or observations explicitly written in the report"
    )
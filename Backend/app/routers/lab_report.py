
import traceback
from pathlib import Path
from decimal import Decimal

from fastapi.responses import FileResponse
from fastapi import (
    APIRouter,
    Depends,
    File,
    UploadFile,
    HTTPException,
    status
)
from sqlalchemy.orm import Session

from app.database.connection import get_db
from app.models.user import User
from app.models.lab_report import LabReport
from app.models.lab_parameter import LabParameter
from app.services.lab_explanation_service import generate_lab_explanation
from app.schemas.lab_report import LabReportResponse

from app.services.lab_report_service import save_lab_report
from app.services.text_extraction_service import extract_text_from_document
from app.services.lab_extraction import extract_lab_report
from app.services.lab_parameter_service import calculate_status

from app.core.dependencies import get_current_user, verify_origin


router = APIRouter(
    prefix="/lab_reports",
    tags=["Lab Reports"]
)



@router.post(
    "/upload",
    response_model=LabReportResponse,
    status_code=status.HTTP_201_CREATED
)
async def upload_lab_report(
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    _origin: None = Depends(verify_origin)
):
    file_path = None
    report_id = None

    try:
        # 1. Save uploaded file
        file_path, file_type = await save_lab_report(file)

        # 2. Create initial report record
        new_report = LabReport(
            user_id=current_user.id,
            original_filename=Path(
                file.filename or "report"
            ).name,
            file_path=file_path,
            file_type=file_type,
            processing_status="processing"
        )

        db.add(new_report)
        db.commit()
        db.refresh(new_report)

        report_id = new_report.id

        # 3. Extract text using OCR
        extracted_text = await extract_text_from_document(
            file_path,
            file_type
        )

        if not extracted_text or not extracted_text.strip():
            raise ValueError("No readable text found in the document")

        # 4. First LLM call: Extract structured laboratory data
        extraction = await extract_lab_report(extracted_text)

        # 5. Update report information
        new_report.extracted_text = extracted_text
        new_report.report_date = extraction.report_date
        new_report.report_type = extraction.report_type

        # 6. Prepare structured data for explanation LLM
        parameters_for_explanation = []

        # 7. Save extracted parameters and calculate statuses
        for parameter in extraction.parameters:

            if parameter.measured_value is None:
                continue

            parameter_status = calculate_status(parameter)

            new_parameter = LabParameter(
                report_id=new_report.id,
                parameter_name=parameter.parameter_name,
                measured_value=Decimal(
                    str(parameter.measured_value)
                ),
                unit=parameter.unit,
                reference_min=(
                    Decimal(str(parameter.reference_min))
                    if parameter.reference_min is not None
                    else None
                ),
                reference_max=(
                    Decimal(str(parameter.reference_max))
                    if parameter.reference_max is not None
                    else None
                ),
                reference_range_text=parameter.reference_range_text,
                status=parameter_status
            )

            db.add(new_parameter)

            # Prepare data for second LLM call
            parameters_for_explanation.append({
                "parameter_name": parameter.parameter_name,
                "measured_value": parameter.measured_value,
                "unit": parameter.unit,
                "reference_range": parameter.reference_range_text,
                "reference_min": parameter.reference_min,
                "reference_max": parameter.reference_max,
                "status": parameter_status
            })

        # 8. Prepare report data for explanation
        report_data = {
            "report_type": extraction.report_type,
            "report_date": (
                str(extraction.report_date)
                if extraction.report_date
                else None
            ),
            "parameters": parameters_for_explanation,
            "observations": extraction.observations
        }

        # 9. Second LLM call: Generate summary and suggestions
        explanation = await generate_lab_explanation(report_data)

        # 10. Save generated explanation
        new_report.summary = explanation.summary
        new_report.suggestions = explanation.suggestions

        # 11. Mark processing as completed
        new_report.processing_status = "completed"

        db.commit()
        db.refresh(new_report)

        return new_report

    except Exception as exc:

        db.rollback()

        print("\n========== LAB REPORT ERROR ==========")
        traceback.print_exc()
        print("======================================\n")

        if report_id is not None:
            try:
                report = db.query(LabReport).filter(
                    LabReport.id == report_id,
                    LabReport.user_id == current_user.id
                ).first()

                if report:
                    report.processing_status = "processing_failed"
                    db.commit()

            except Exception:
                db.rollback()
                traceback.print_exc()

        elif file_path:
            Path(file_path).unlink(missing_ok=True)

        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Lab report processing failed"
        ) from exc


@router.get("/",response_model=list[LabReportResponse])
async def get_all_reports(
    db:Session=Depends(get_db),
    current_user:User=Depends(get_current_user)
    ):

    reports=db.query(LabReport).filter(
        LabReport.user_id==current_user.id
    ).all()

    return reports




@router.get("/{report_id}",response_model=LabReportResponse)
def get_report_by_id(
    report_id:int,
    db:Session=Depends(get_db),
    current_user:User=Depends(get_current_user)):


    report=db.query(LabReport).filter(
        LabReport.user_id==current_user.id
    ).filter(
        LabReport.id==report_id
    ).first()

    if report is None:
        raise HTTPException(
            status_code=404,
            detail="Lab report not found"
        )
    return report





@router.get("/{report_id}/download")
async def download_report(
    report_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    # 1. Find the report belonging to the logged-in user
    report = db.query(LabReport).filter(
        LabReport.id == report_id,
        LabReport.user_id == current_user.id
    ).first()

    # 2. Check whether the report exists
    if report is None:
        raise HTTPException(
            status_code=404,
            detail="Lab report not found"
        )

    # 3. Get the original file path
    file_path = Path(report.file_path)

    # 4. Check whether the file actually exists
    if not file_path.is_file():
        raise HTTPException(
            status_code=404,
            detail="Original report file not found"
        )

    # 5. Return the file as a download
    return FileResponse(
        path=str(file_path),
        filename=report.original_filename,
        media_type="application/octet-stream"
    )

    
@router.delete("/{report_id}")
async def delete_report(
    report_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):

    report=db.query(LabReport).filter(
        LabReport.id==report_id,
        LabReport.user_id==current_user.id
    ).first()

    if not report:
        raise HTTPException(
            status_code=404,
            detail="Lab report not exist"
        )
    
    file_path = Path(report.file_path)

    db.delete(report)
    db.commit()

    file_path.unlink(missing_ok=True)

    return {"message": "Lab report deleted successfully"}
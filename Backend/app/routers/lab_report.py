from pathlib import Path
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
from app.schemas.lab_report import LabReportResponse
from app.services.lab_report_service import save_lab_report

# Adjust these imports to the actual files containing your functions.
from app.core.dependencies import get_current_user,verify_origin


router=APIRouter(
    prefix="/lab_reports",
    tags=["Lab Reports"]
)


@router.post(
    "/upload",
    response_model=LabReportResponse,
    status_code=status.HTTP_201_CREATED)
async def upload_lab_report(
    file:UploadFile=File(...),
    current_user:User=Depends(get_current_user),
    db:Session=Depends(get_db),
    _origin:None=Depends(verify_origin)
):
    file_path=None
    try:
        file_path,file_type= await save_lab_report(file)

        # Create database record
        new_report = LabReport(
            user_id=current_user.id,
            original_filename=Path(file.filename or "report").name,
            file_path=file_path,
            file_type=file_type,
            processing_status="uploaded"
        )

        db.add(new_report)
        db.commit()
        db.refresh(new_report)

        return new_report

    except Exception:
        db.rollback()

        if file_path:
            Path(file_path).unlink(missing_ok=True)

        raise



from app.services.text_extraction_service import extract_text_from_document


#for testing  this code should removed 
@router.post("/process")
async def process(file:UploadFile=File(...)):
    file_path,file_type= await save_lab_report(file)
    return await extract_text_from_document(file_path,file_type)




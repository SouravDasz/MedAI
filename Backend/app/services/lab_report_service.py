import uuid
import os
from pathlib import Path
from fastapi import UploadFile,HTTPException

UPLOAD_DIR=Path("app/uploads/lab_reports")

ALLOWED_TYPES = {
    "application/pdf": ".pdf",
    "image/jpeg": ".jpg",
    "image/png": ".png"
}

MAX_FILE_SIZE=10*1024*1024


async def save_lab_report(file:UploadFile)->tuple[str,str]:

    if file.content_type not in ALLOWED_TYPES:
        raise HTTPException(
            status_code=400,
            detail="Only PDF, JPG and PNG files are allowed."
        )

    UPLOAD_DIR.mkdir(parents=True,exist_ok=True)

    extension=ALLOWED_TYPES[file.content_type]

    filename=f"{uuid.uuid4().hex}{extension}"

    file_path=UPLOAD_DIR/filename

    size=0

    try:
        with file_path.open("wb") as buffer:
            while chunk := await file.read(1024*1024):
                size+=len(chunk)

                if size>MAX_FILE_SIZE:
                    raise HTTPException(
                        status_code=413,
                        detail="File size must not exceed 10 MB"
                    )
                buffer.write(chunk)

    except Exception:
        file_path.unlink(missing_ok=True)
        raise
    finally:
        await file.close()
    return str(file_path), extension.lstrip(".")


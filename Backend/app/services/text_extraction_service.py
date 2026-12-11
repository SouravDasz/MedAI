import pymupdf

from app.services.llamaparse_service import extract_text_with_llamaparse


def extract_text_from_pdf(file_path: str) -> str:
    extracted_text = []

    with pymupdf.open(file_path) as pdf:
        for page in pdf:
            text = page.get_text()
            extracted_text.append(text)

    return "\n".join(extracted_text).strip()


async def extract_text_from_document(
    file_path: str,
    file_type: str
) -> str:

    file_type = file_type.lower().lstrip(".")

    # Images always go through LlamaParse.
    if file_type in {"jpg", "jpeg", "png"}:
        return await extract_text_with_llamaparse(file_path)

    # First try local PDF extraction.
    if file_type == "pdf":
        extracted_text = extract_text_from_pdf(file_path)

        # Use local extraction if sufficient text is available.
        if len(extracted_text) >= 50:
            return extracted_text

        # Otherwise use cloud document parsing.
        return await extract_text_with_llamaparse(file_path)

    raise ValueError("Unsupported document format")

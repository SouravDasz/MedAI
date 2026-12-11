from llama_cloud import AsyncLlamaCloud
from app.core.config import settings


async def extract_text_with_llamaparse(file_path: str) -> str:

    client = AsyncLlamaCloud(
        api_key=settings.LLAMA_CLOUD_API_KEY
    )

    # Upload the document
    uploaded_file = await client.files.create(
        file=file_path,
        purpose="parse"
    )

    # Parse the uploaded document
    result = await client.parsing.parse(
        file_id=uploaded_file.id,
        tier="fast",
        version="latest",
        expand=["markdown"]
    )

    # Combine text from all pages
    extracted_pages = []

    for page in result.markdown.pages:
        if page.success:
            extracted_pages.append(page.markdown)

    return "\n\n".join(extracted_pages)

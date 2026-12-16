
import asyncio

from langchain_core.exceptions import OutputParserException

from app.services.llm import structured_llm
from app.prompts.lab_extraction_prompt import lab_extraction_prompt
from app.schemas.lab_extraction import (
    LabReportExtraction,
    ExtractedLabParameter
)

import tiktoken


# Build the extraction chain
extraction_chain = lab_extraction_prompt | structured_llm


# Tokenizer
tokenizer = tiktoken.get_encoding("cl100k_base")


def split_text_into_chunks(
    text: str,
    max_tokens: int = 2000,
    overlap: int = 100
) -> list[str]:

    tokens = tokenizer.encode(text)

    chunks = []

    start = 0

    while start < len(tokens):

        end = min(start + max_tokens, len(tokens))

        chunk_tokens = tokens[start:end]

        chunk_text = tokenizer.decode(chunk_tokens)

        chunks.append(chunk_text)

        if end == len(tokens):
            break

        start = end - overlap

    return chunks


async def extract_single_chunk(chunk: str) -> LabReportExtraction:

    result = await extraction_chain.ainvoke({
        "ocr_text": chunk
    })

    if not isinstance(result, LabReportExtraction):
        raise ValueError("Invalid LLM extraction response")

    return result


async def extract_lab_report(
    ocr_text: str
) -> LabReportExtraction:

    if not ocr_text or not ocr_text.strip():
        raise ValueError("OCR text is empty")

    chunks = split_text_into_chunks(ocr_text)

    all_parameters = []
    all_observations = []
    report_date = None

    for index, chunk in enumerate(chunks):

        try:
            result = await extract_single_chunk(chunk)

            all_parameters.extend(result.parameters)

            all_observations.extend(result.observations)

            if report_date is None and result.report_date:
                report_date = result.report_date

            # Small pause between requests
            if index < len(chunks) - 1:
                await asyncio.sleep(2)

        except OutputParserException as exc:
            raise ValueError(
                f"Structured output failed for chunk {index + 1}"
            ) from exc

        except Exception as exc:
            raise RuntimeError(
                f"Extraction failed for chunk {index + 1}: {exc}"
            ) from exc

    # Combine extracted results
    return LabReportExtraction(
        report_date=report_date,
        parameters=all_parameters,
        observations=list(dict.fromkeys(all_observations))
    )

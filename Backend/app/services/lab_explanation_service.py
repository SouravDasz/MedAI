
from langchain_groq import ChatGroq

from app.core.config import settings
from app.schemas.lab_explanation import LabReportExplanation


llm = ChatGroq(
    model="openai/gpt-oss-120b",
    temperature=0,
    api_key=settings.GROQ_API_KEY
)

structured_llm = llm.with_structured_output(
    LabReportExplanation,
    method="json_schema"
)


async def generate_lab_explanation(report_data: dict) -> LabReportExplanation:

    prompt = f"""
    You are an assistant that explains laboratory report
    measurements in simple language.

    Analyze ONLY the supplied structured data.

    Rules:
    1. Explain the actual measurements and their calculated statuses.
    2. Do not invent measurements, reference ranges, symptoms,
       diagnoses, or medical history.
    3. Explain that abnormal results do not automatically
       establish a disease.
    4. If reference ranges are unavailable, explicitly acknowledge
       that the result cannot be classified using a reference range.
    5. Do not recommend medicines, dosages, or treatments.
    6. Provide cautious general next steps.
    7. Recommend discussing abnormal or concerning findings
       with a qualified healthcare professional.
    8. Keep the summary short, around 2-4 sentences.
    9. Provide 2-4 concise suggestions where appropriate.
    10. Never claim that the patient is healthy or has a disease.

    Laboratory report data:
    {report_data}
    """

    result = await structured_llm.ainvoke(prompt)

    return result

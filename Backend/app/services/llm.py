
import os

from dotenv import load_dotenv
from langchain_groq import ChatGroq

from app.schemas.lab_extraction import LabReportExtraction

load_dotenv()

GROQ_API_KEY = os.getenv("GROQ_API_KEY")

if not GROQ_API_KEY:
    raise ValueError("GROQ_API_KEY is missing")

llm = ChatGroq(
    model="openai/gpt-oss-120b",
    temperature=0,
    api_key=GROQ_API_KEY,
    max_tokens=4096,
    max_retries=2,
    timeout=60
)

structured_llm = llm.with_structured_output(
    LabReportExtraction,
    method="json_schema"
)

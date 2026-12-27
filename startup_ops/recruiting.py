import re
from io import BytesIO
from pathlib import Path

from pypdf import PdfReader
from pypdf.errors import PyPdfError


CATALOG = {
    "demo-01": """Avery Chen
ML Platform Engineer
Skills: Python, LangGraph, FastAPI, PostgreSQL, Docker
Experience: Built Python and LangGraph agents with human approval and deployed a FastAPI service on Render.
Education: BSc Computer Science""",
    "demo-02": """Jordan Ellis
Workflow Automation Engineer
Skills: Python, Airflow, SQL, Docker, AWS
Experience: Shipped Python data workflows on AWS and operationalized LLM evaluation.
Education: BSc Information Systems""",
    "demo-03": """Samira Patel
Applied AI Engineer
Skills: TypeScript, Python, MCP, FastAPI, LangChain
Experience: Built internal MCP tools and monitored production FastAPI inference services.
Education: MSc Computer Science""",
}


def resume_text(filename: str, data: bytes) -> str:
    suffix = Path(filename).suffix.casefold()
    if suffix == ".pdf":
        try:
            reader = PdfReader(BytesIO(data))
            if reader.is_encrypted or len(reader.pages) > 30:
                raise ValueError("Choose an unencrypted PDF with at most 30 pages.")
            text = "\n".join(page.extract_text() or "" for page in reader.pages)
        except PyPdfError as error:
            raise ValueError("The PDF could not be read.") from error
    elif suffix in {".txt", ".md"}:
        try:
            text = data.decode("utf-8-sig")
        except UnicodeDecodeError as error:
            raise ValueError("Text resumes must use UTF-8 encoding.") from error
    else:
        raise ValueError("Use a PDF, TXT or Markdown resume.")
    if not text.strip():
        raise ValueError("No selectable text was found in the resume.")
    return text[:32000]


def criteria(description: str, explicit: str) -> list[str]:
    lines = explicit.splitlines() or [
        line.split(":", 1)[1] for line in description.splitlines()
        if re.match(r"\s*(required|must.have|required skills|requirements)\s*:", line, re.I)
    ]
    items = [item.strip() for line in lines for item in re.split(r"[,;]", line) if item.strip()]
    unique = list({item.casefold(): item for item in items}.values())
    if not (1 <= len(unique) <= 12) or any(len(item) > 80 for item in unique):
        raise ValueError("Enter 1 to 12 short job criteria, or list them on a ‘Required:’ line in the description.")
    return unique


def extract(text: str) -> tuple[dict, list[str]]:
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    first = lines[0] if lines else ""
    next_line = lines[1] if len(lines) > 1 else ""
    email = re.search(r"[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}", text)
    sections = {}
    for line in lines:
        match = re.match(r"^(skills|experience|education)\s*:\s*(.+)$", line, re.I)
        if match:
            sections[match[1].casefold()] = match[2][:300]
    return ({"name": first[:100], "headline": next_line[:140],
             "email": email.group(0) if email else None, **sections}, lines[1:])


def evaluate(candidate_id: str, text: str, requirements: list[str]) -> dict:
    profile, lines = extract(text)
    matches = []
    for requirement in requirements:
        pattern = re.compile(r"(?<!\w)" + re.escape(requirement) + r"(?!\w)", re.I)
        evidence = None
        for number, line in enumerate(lines, start=2):
            hit = pattern.search(line)
            if hit:
                evidence = {"line": number, "excerpt": line[max(0, hit.start() - 130):hit.end() + 150]}
                break
        matches.append({"criterion": requirement, "evidence": evidence})
    confirmed = [item["criterion"] for item in matches if item["evidence"]]
    missing = [item["criterion"] for item in matches if not item["evidence"]]
    if missing:
        next_action = f"Ask the candidate for examples covering {', '.join(missing)}."
    else:
        next_action = "Have a recruiter verify the cited experience in a structured screening conversation."
    return {"id": candidate_id, "profile": profile, "matches": matches, "matched": len(confirmed),
            "summary": (f"Resume text mentions {', '.join(confirmed)}." if confirmed
                        else "No listed criterion appeared in the extracted resume text."),
            "next_action": next_action}


def recruit(description: str, explicit: str, include_demo: bool, upload: str) -> dict:
    requirements = criteria(description, explicit.strip())
    pool = dict(CATALOG) if include_demo else {}
    if upload.strip():
        pool["uploaded"] = upload
    if not pool:
        raise ValueError("Choose the demo candidate database or provide a resume.")
    evaluations = [evaluate(candidate_id, text, requirements) for candidate_id, text in pool.items()]
    return {"criteria": requirements, "candidates": evaluations,
            "method": "Evidence counts resume mentions. Verify each match and gap before deciding on next steps."}

"""
AI Service — Gemini 2.5 Flash
Handles: timetable parsing, file classification, deadline extraction.

Improvements over basic version:
- Structured JSON output via response_mime_type (no regex fragility)
- PDF sent as base64 directly to Gemini (better accuracy than text extract)
- Date range detection for exam periods
- Fuzzy subject matching as fallback
- Retry logic on API failure
- Confidence boosted by filename signals
"""

import google.generativeai as genai
import base64
import json
import re
import io
import logging
import asyncio
from datetime import datetime, date
from config import get_settings
from models.schemas import TimetableParseResponse, SubjectCreate, ClassificationResult, FileTypeEnum

logger = logging.getLogger(__name__)

SUBJECT_COLORS = [
    "#7c5cfc", "#22d3ee", "#22c55e", "#f97316",
    "#f43f5e", "#e879f9", "#fbbf24", "#3b82f6",
]

# Filename keywords → file type hints (boosts classification accuracy)
FILENAME_TYPE_HINTS: dict[str, FileTypeEnum] = {
    "assignment": FileTypeEnum.assignment, "assign": FileTypeEnum.assignment,
    "lab":        FileTypeEnum.lab,        "practical": FileTypeEnum.lab,
    "notes":      FileTypeEnum.notes,      "lecture":   FileTypeEnum.notes,
    "lec":        FileTypeEnum.notes,      "unit":      FileTypeEnum.notes,
    "question":   FileTypeEnum.question_paper, "qp":    FileTypeEnum.question_paper,
    "exam":       FileTypeEnum.question_paper, "paper":  FileTypeEnum.question_paper,
    "notice":     FileTypeEnum.notice,     "circular":  FileTypeEnum.notice,
    "timetable":  FileTypeEnum.notice,
}


def _get_model(model_name: str = "gemini-2.0-flash") -> genai.GenerativeModel:
    settings = get_settings()
    genai.configure(api_key=settings.gemini_api_key)
    return genai.GenerativeModel(model_name)


def _hint_from_filename(filename: str) -> FileTypeEnum | None:
    lower = filename.lower()
    for keyword, ftype in FILENAME_TYPE_HINTS.items():
        if keyword in lower:
            return ftype
    return None


def _fuzzy_subject_match(text: str, subject_list: list[dict]) -> tuple[str, float]:
    """
    Fallback: scan extracted text for subject name/code mentions.
    Returns (subject_code, confidence_boost).
    """
    lower = text.lower()
    best_code = "UNKNOWN"
    best_score = 0.0
    for s in subject_list:
        score = 0.0
        name_words = s["name"].lower().split()
        code_lower = s["code"].lower()
        short_lower = s.get("short_name", "").lower()
        # Code exact match is strongest signal
        if code_lower in lower:
            score += 0.4
        if short_lower and short_lower in lower:
            score += 0.3
        # Count how many name words appear
        hits = sum(1 for w in name_words if len(w) > 3 and w in lower)
        score += min(hits / max(len(name_words), 1), 0.4)
        if score > best_score:
            best_score = score
            best_code = s["code"]
    return best_code, min(best_score, 0.85)


# ─── Timetable Parsing ───────────────────────────────────────

async def parse_timetable(
    file_bytes: bytes,
    mime_type: str,
    semester: int = 1,
) -> TimetableParseResponse:
    """Parse timetable image/PDF with Gemini, extract subjects."""
    model = _get_model("gemini-2.0-flash")

    if mime_type.startswith("image/"):
        content = [
            {"mime_type": mime_type, "data": file_bytes},
            TIMETABLE_PROMPT,
        ]
    elif mime_type == "application/pdf":
        # Send PDF as base64 inline
        content = [
            {
                "mime_type": "application/pdf",
                "data": file_bytes,
            },
            TIMETABLE_PROMPT,
        ]
    else:
        text = file_bytes.decode("utf-8", errors="ignore")[:8000]
        content = [f"Timetable text:\n\n{text}\n\n{TIMETABLE_PROMPT}"]

    for attempt in range(2):
        try:
            response = model.generate_content(
                content,
                generation_config=genai.types.GenerationConfig(
                    response_mime_type="application/json",
                    temperature=0.1,
                ),
            )
            raw = response.text
            subjects = _parse_timetable_json(raw, semester)
            return TimetableParseResponse(subjects=subjects, raw_text_preview=raw[:400])
        except Exception as e:
            logger.warning(f"Timetable parse attempt {attempt+1} failed: {e}")
            if attempt == 0:
                await asyncio.sleep(1)

    return TimetableParseResponse(subjects=[], raw_text_preview="Failed to parse")


TIMETABLE_PROMPT = """\
Extract all academic subjects from this college timetable.
Return ONLY a JSON object — no markdown, no explanation.

{
  "subjects": [
    {
      "code": "CS301",
      "name": "Data Structures and Algorithms",
      "short_name": "DSA",
      "credits": 4,
      "slot_info": "MON 9AM, WED 11AM"
    }
  ]
}

Rules:
- code: visible subject code, or a 2-5 letter abbreviation if absent
- short_name: 2-4 uppercase letters used on cards
- credits: number if shown, else null
- slot_info: schedule string, else null
- Deduplicate — each subject exactly once
- Include labs only if they have a distinct code
"""


def _parse_timetable_json(raw: str, semester: int) -> list[SubjectCreate]:
    try:
        # Strip possible markdown fences
        clean = re.sub(r"```(?:json)?|```", "", raw).strip()
        data = json.loads(clean)
        subjects = []
        for i, s in enumerate(data.get("subjects", [])):
            if not s.get("name"):
                continue
            subjects.append(SubjectCreate(
                code=s.get("code", f"SUB{i+1}").strip().upper(),
                name=s.get("name", "Unknown Subject").strip(),
                short_name=s.get("short_name", s.get("code", "SUB")[:4]).strip().upper(),
                credits=s.get("credits"),
                slot_info=s.get("slot_info"),
                color=SUBJECT_COLORS[i % len(SUBJECT_COLORS)],
                semester=semester,
            ))
        return subjects
    except Exception as e:
        logger.error(f"Timetable JSON parse error: {e} | raw: {raw[:200]}")
        return []


# ─── File Classification ─────────────────────────────────────

async def classify_file(
    file_bytes: bytes,
    filename: str,
    mime_type: str,
    subject_list: list[dict],
) -> ClassificationResult:
    """
    Classify uploaded file with Gemini.
    Returns subject, file_type, deadlines (with ranges), summary.
    """
    model = _get_model("gemini-2.0-flash")

    subjects_str = "\n".join(
        f"- {s['code']}: {s['name']} (abbr: {s.get('short_name', '')})"
        for s in subject_list
    ) or "No subjects yet — use best guess, set subject_code='UNKNOWN'."

    today_str = date.today().isoformat()
    extracted_text = await _extract_text(file_bytes, mime_type)

    # Filename hint for file_type — helps when content is ambiguous
    type_hint = _hint_from_filename(filename)
    type_hint_str = f"\nFilename strongly suggests file_type = '{type_hint.value}'." if type_hint else ""

    prompt = CLASSIFICATION_PROMPT.format(
        subjects_str=subjects_str,
        filename=filename,
        mime_type=mime_type,
        extracted_text=extracted_text[:3500],
        today=today_str,
        type_hint=type_hint_str,
    )

    if mime_type.startswith("image/"):
        content = [{"mime_type": mime_type, "data": file_bytes}, prompt]
    elif mime_type == "application/pdf" and len(file_bytes) < 8_000_000:
        # Send PDF directly for better accuracy
        content = [{"mime_type": "application/pdf", "data": file_bytes}, prompt]
    else:
        content = [prompt]

    for attempt in range(2):
        try:
            response = model.generate_content(
                content,
                generation_config=genai.types.GenerationConfig(
                    response_mime_type="application/json",
                    temperature=0.1,
                ),
            )
            result = _parse_classification_json(response.text, filename)

            # Fuzzy fallback: if Gemini returns UNKNOWN but we can detect from text
            if result.subject_code == "UNKNOWN" and subject_list and extracted_text:
                fuzzy_code, fuzzy_conf = _fuzzy_subject_match(
                    extracted_text + " " + filename, subject_list
                )
                if fuzzy_conf > 0.35:
                    result.subject_code = fuzzy_code
                    result.confidence = round(fuzzy_conf, 2)

            # Apply filename type hint if AI returned 'other' ambiguously
            if type_hint and result.file_type == FileTypeEnum.other:
                result.file_type = type_hint

            return result
        except Exception as e:
            logger.warning(f"Classification attempt {attempt+1} failed: {e}")
            if attempt == 0:
                await asyncio.sleep(1)

    return _default_classification(filename, type_hint)


CLASSIFICATION_PROMPT = """\
You are classifying an academic file for a college student.
Return ONLY a JSON object — no markdown, no explanation.

Today's date: {today}

Student's subjects:
{subjects_str}

File info:
- Filename: {filename}
- MIME type: {mime_type}{type_hint}
- Extracted text preview:
{extracted_text}

Return this JSON exactly:
{{
  "subject_code": "matching subject code from the list, or UNKNOWN",
  "file_type": "notes | assignment | lab | question_paper | notice | other",
  "confidence": 0.85,
  "deadlines": [
    {{
      "date": "YYYY-MM-DD",
      "end_date": "YYYY-MM-DD or null",
      "label": "short description of this deadline",
      "time": "HH:MM:00",
      "deadline_type": "submission | exam | event | other"
    }}
  ],
  "summary": "one sentence, max 15 words",
  "suggested_filename": "descriptive_name_without_extension"
}}

Rules for deadlines:
- Extract ALL due dates, submission deadlines, exam dates, project periods mentioned
- If a range is mentioned (e.g. 'March 16-26', 'week 5 to 7'), set end_date, else null
- date and end_date must be in YYYY-MM-DD format using today ({today}) as reference
- Empty array [] if no dates are mentioned

Rules for confidence:
- 0.9+ if subject code explicitly mentioned in file content
- 0.7-0.9 if subject name clearly matches
- 0.5-0.7 if content is relevant but not explicit
- 0.3-0.5 if only partial match
- 0.0-0.3 if guessing

Rules for suggested_filename:
- descriptive, underscore-separated, no extension, no special chars
- e.g. DS_Assignment3_LinkedLists, OS_Lab5_PageReplacement
"""


def _parse_classification_json(raw: str, filename: str) -> ClassificationResult:
    try:
        clean = re.sub(r"```(?:json)?|```", "", raw).strip()
        # Handle nested JSON in case model wraps it
        match = re.search(r'\{[\s\S]*\}', clean)
        if not match:
            raise ValueError("No JSON object found")
        data = json.loads(match.group())

        # Parse deadlines — include end_date and deadline_type
        deadlines = []
        for dl in data.get("deadlines", []):
            if not dl.get("date"):
                continue
            # Validate date format
            try:
                datetime.strptime(dl["date"], "%Y-%m-%d")
            except ValueError:
                continue
            entry = {
                "date": dl["date"],
                "label": dl.get("label", "Deadline"),
                "time": dl.get("time", "23:59:00"),
                "deadline_type": dl.get("deadline_type", "submission"),
            }
            if dl.get("end_date") and dl["end_date"] != dl["date"] and dl["end_date"] != "null":
                try:
                    datetime.strptime(dl["end_date"], "%Y-%m-%d")
                    entry["end_date"] = dl["end_date"]
                except ValueError:
                    pass
            deadlines.append(entry)

        raw_type = data.get("file_type", "other")
        try:
            ftype = FileTypeEnum(raw_type)
        except ValueError:
            ftype = FileTypeEnum.other

        return ClassificationResult(
            subject_code=data.get("subject_code", "UNKNOWN").strip().upper(),
            subject_name=None,
            file_type=ftype,
            confidence=float(data.get("confidence", 0.0)),
            deadlines=deadlines,
            summary=data.get("summary", "Uploaded file")[:120],
            suggested_filename=data.get("suggested_filename", filename.rsplit(".", 1)[0]),
        )
    except Exception as e:
        logger.error(f"Classification parse error: {e} | raw: {raw[:300]}")
        return _default_classification(filename)


def _default_classification(filename: str, type_hint: FileTypeEnum | None = None) -> ClassificationResult:
    return ClassificationResult(
        subject_code="UNKNOWN",
        subject_name=None,
        file_type=type_hint or FileTypeEnum.other,
        confidence=0.0,
        deadlines=[],
        summary="Could not classify this file automatically",
        suggested_filename=filename.rsplit(".", 1)[0],
    )


# ─── Text Extraction ─────────────────────────────────────────

async def _extract_text(file_bytes: bytes, mime_type: str) -> str:
    """Extract readable text — used as context fallback when not sending binary."""
    try:
        if mime_type == "application/pdf":
            import fitz  # PyMuPDF
            doc = fitz.open(stream=file_bytes, filetype="pdf")
            parts = []
            for page in doc[:6]:
                parts.append(page.get_text())
            return "\n".join(parts)[:4000]

        elif mime_type == "text/plain":
            return file_bytes.decode("utf-8", errors="ignore")[:4000]

        elif "wordprocessingml" in mime_type or "msword" in mime_type:
            import zipfile
            import xml.etree.ElementTree as ET
            with zipfile.ZipFile(io.BytesIO(file_bytes)) as z:
                if "word/document.xml" in z.namelist():
                    with z.open("word/document.xml") as f:
                        tree = ET.parse(f)
                        ns = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
                        return " ".join(
                            t.text or "" for t in tree.iter(f"{ns}t")
                        )[:4000]

        elif mime_type.startswith("image/"):
            return "(image — Gemini Vision will analyze directly)"

    except Exception as e:
        logger.warning(f"Text extraction failed for {mime_type}: {e}")
    return ""

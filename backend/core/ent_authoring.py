"""Portable UNT authoring format and selection from reusable question blocks."""
import random
import re
from io import BytesIO
from pathlib import PurePosixPath
import base64

from docx import Document
from docx.oxml.ns import qn
from docx.table import Table
from docx.text.paragraph import Paragraph

from core.ent_rules import SUBJECT_LABELS, subject_blueprint, question_issues


def document_text(raw: bytes, extension: str) -> str:
    if extension == ".pdf":
        from pypdf import PdfReader
        reader = PdfReader(BytesIO(raw))
        if len(reader.pages) > 300:
            raise ValueError("PDF: 300 беттен аспауы керек")
        parts = []
        for page in reader.pages:
            contents = page.get_contents()
            if contents is not None and len(contents.get_data()) > 8*1024*1024:
                raise ValueError("PDF беті тым үлкен")
            parts.append(page.extract_text() or "")
        return "\n".join(parts)
    doc = Document(BytesIO(raw))
    if doc.element.xpath(".//m:oMath"):
        raise ValueError("Word формулаларын LaTeX мәтініне айналдырыңыз.")
    lines = []
    def consume(paragraph):
        lines.append(paragraph.text)
        for blip in paragraph._p.xpath(".//a:blip"):
            part = doc.part.related_parts.get(blip.get(qn("r:embed")))
            if part is not None:
                name = PurePosixPath(str(part.partname)).name
                lines.append("<embedded_image> " + name + " " + base64.b64encode(part.blob).decode("ascii"))
    for block in doc.element.body.iterchildren():
        if block.tag == qn("w:p"):
            consume(Paragraph(block, doc))
        elif block.tag == qn("w:tbl"):
            for row in Table(block, doc).rows:
                for cell in row.cells:
                    for paragraph in cell.paragraphs:
                        consume(paragraph)
    return "\n".join(lines)


def parse_tagged(text: str):
    """Explicit subject-local slots and keys, including shared contexts and matching."""
    questions, contexts = [], []
    subject = None
    current = None
    target = None
    for line in text.splitlines():
        line = line.strip()
        if not line:
            continue
        match = re.match(r"^<([a-z_]+)>\s*(.*)$", line, re.I)
        if not match:
            if target is None:
                raise ValueError("Белгісіз мәтін: " + line[:80])
            obj, field = target
            obj[field] += "\n" + line
            continue
        tag, value = match.group(1).lower(), match.group(2)
        target = None
        if tag == "subject":
            subject = value.strip()
            if subject not in SUBJECT_LABELS:
                raise ValueError("Белгісіз пән: " + subject)
            current = None
        elif tag == "context":
            number, _, content = value.partition(" ")
            if not subject or not number.isdigit():
                raise ValueError("<context> үшін пән және сұрақ нөмірі қажет")
            context = {"subject": subject, "start_position": int(number)-1, "content": content}
            contexts.append(context)
            target = (context, "content")
            current = None
        elif tag == "question":
            number, _, prompt = value.partition(" ")
            if not subject or not number.isdigit():
                raise ValueError("<question> үшін пән және сұрақ нөмірі қажет")
            position = int(number)-1
            slots = subject_blueprint(subject)["slots"]
            if not 0 <= position < len(slots):
                raise ValueError("Қате сұрақ нөмірі: " + number)
            current = {"subject": subject, "position": position, "prompt": prompt, "question_type": slots[position]["question_type"], "options": [], "matching_pairs": [], "explanation": "", "context_mode": "shared", "context_override": "", "image_url": ""}
            questions.append(current)
            target = (current, "prompt")
        elif current is not None and tag in ("variant", "variant_correct"):
            option = {"text": value, "is_correct": tag == "variant_correct"}
            current["options"].append(option)
            target = (option, "text")
        elif current is not None and tag == "pair":
            letter, _, label = value.partition(" ")
            if letter not in ("A", "B", "C", "D"):
                raise ValueError("<pair> A мәтін пішімін қолданыңыз")
            pair = {"left_text": label, "correct_option_position": ord(letter)-65}
            current["matching_pairs"].append(pair)
            target = (pair, "left_text")
        elif current is not None and tag == "key":
            letters = value.replace(",", " ").upper().split()
            if not letters or any(len(c) != 1 or not "A" <= c <= "F" or ord(c)-65 >= len(current["options"]) for c in letters):
                raise ValueError("Жауап кілті қате: " + value)
            for i, option in enumerate(current["options"]):
                option["is_correct"] = chr(65+i) in letters
        elif current is not None and tag == "embedded_image":
            filename, _, encoded = value.partition(" ")
            if current.get("embedded_image") or current.get("image_file_id"):
                raise ValueError("Бір сұраққа бір сурет қолдау табады")
            if len(encoded) > 8*1024*1024:
                raise ValueError("Сурет тым үлкен")
            current["embedded_image"] = {"filename": filename, "data": encoded}
        elif current is not None and tag == "image_file_id":
            if not value.isdigit():
                raise ValueError("Сурет ID қате")
            current["image_file_id"] = int(value)
        elif current is not None and tag == "image_width":
            if not value.isdigit():
                raise ValueError("Сурет ені қате")
            current["image_width"] = int(value)
        elif current is not None and tag in ("explanation", "image_url", "context_override", "context_mode", "image_placement", "image_alt"):
            current[tag] = value
            target = (current, tag)
        else:
            raise ValueError("Белгісіз немесе орынсыз белгі: " + tag)
    if not questions:
        raise ValueError("Сұрақтар табылмады")
    return {"questions": questions, "contexts": contexts}


def export_document(questions, contexts):
    doc = Document()
    for subject in dict.fromkeys([q["subject"] for q in questions] + [c["subject"] for c in contexts]):
        doc.add_paragraph("<subject> " + subject)
        for context in contexts:
            if context["subject"] == subject:
                doc.add_paragraph(f"<context> {context['start_position']+1} {context['content']}")
        for q in sorted((q for q in questions if q["subject"] == subject), key=lambda q:q["position"]):
            doc.add_paragraph(f"<question> {q['position']+1} {q['prompt']}")
            for o in q["options"]:
                doc.add_paragraph(("<variant_correct> " if o["is_correct"] else "<variant> ") + o["text"])
            for pair in q["matching_pairs"]:
                if pair["correct_option_position"] is not None:
                    doc.add_paragraph(f"<pair> {chr(65+pair['correct_option_position'])} {pair['left_text']}")
            for key in ("explanation", "context_mode", "context_override", "image_url", "image_file_id", "image_placement", "image_width", "image_alt"):
                if q.get(key):
                    doc.add_paragraph(f"<{key}> {q[key]}")
    buffer = BytesIO()
    doc.save(buffer)
    return buffer.getvalue()


def assemble(rules, bank):
    """Fill standalone slots and entire shared-context blocks without reusing entries."""
    questions, contexts, missing = [], [], []
    for subject, rule in rules.items():
        entries = [entry for entry in bank if entry["subject"] == subject]
        random.SystemRandom().shuffle(entries)
        used = set()
        for block in rule["contexts"]:
            size = block["end"] - block["start"] + 1
            candidates = [e for e in entries if e["id"] not in used and e["kind"] == "context" and len(e["questions"]) == size and e["context"].strip() and (not block["word_range"] or block["word_range"][0] <= len(e["context"].split()) <= block["word_range"][1])]
            if not candidates:
                missing.append(f"{SUBJECT_LABELS[subject]}: №{block['start']+1}–{block['end']+1} контекст")
                continue
            entry = candidates[0]
            used.add(entry["id"])
            contexts.append({"subject": subject, "start_position": block["start"], "content": entry["context"]})
            for offset, q in enumerate(entry["questions"]):
                questions.append({**q, "subject": subject, "position": block["start"]+offset})
        for slot in rule["slots"]:
            if slot["context_start"] is not None:
                continue
            entry = next((e for e in entries if e["id"] not in used and e["kind"] == slot["question_type"] and len(e["questions"]) == 1 and not question_issues(e["questions"][0], slot)), None)
            if not entry:
                missing.append(f"{SUBJECT_LABELS[subject]}: №{slot['number']} ({slot['question_type']})")
                continue
            used.add(entry["id"])
            questions.append({**entry["questions"][0], "subject": subject, "position": slot["position"]})
    return questions, contexts, missing

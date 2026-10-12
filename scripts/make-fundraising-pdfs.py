"""Render the send-worthy fundraising docs to PDF in the house style.

MD stays the source of truth in the repo; this produces what actually gets
emailed. Re-run after editing any of the Markdown.

    python3 scripts/make-fundraising-pdfs.py
"""
import re
import pathlib
from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.platypus import (
    BaseDocTemplate, Frame, KeepTogether, PageBreak, PageTemplate, Paragraph, Spacer, Table, TableStyle,
)

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / "docs" / "fundraising"
OUT = ROOT / "docs" / "fundraising" / "pdf"

DOCS = [
    ("ONE-PAGER.md", "PerpsX-One-Pager.pdf", "PerpsX — One Pager"),
    ("RAISE.md", "PerpsX-Raise.pdf", "PerpsX — Raise"),
    ("BUDGET.md", "PerpsX-Budget.pdf", "PerpsX — Budget Inputs"),
    ("TECHNICAL-CASE-STUDY.md", "PerpsX-Technical-Case-Study.pdf",
     "PerpsX — Technical Review"),
]

INK = colors.HexColor("#111114")
BODY = colors.HexColor("#33333A")
MUTED = colors.HexColor("#6B6B75")
RULE = colors.HexColor("#DCDCE2")
ACCENT = colors.HexColor("#5E7A00")   # brand lime, darkened to stay legible on white
PANEL = colors.HexColor("#F6F7F1")


def st(name, **kw):
    base = dict(fontName="Helvetica", fontSize=9.8, leading=14.5, textColor=BODY,
                alignment=TA_LEFT, spaceAfter=0)
    base.update(kw)
    return ParagraphStyle(name, **base)


S = {
    "h1": st("h1", fontName="Helvetica-Bold", fontSize=26, leading=30,
             textColor=INK, spaceAfter=4),
    "h2": st("h2", fontName="Helvetica-Bold", fontSize=15, leading=20,
             textColor=INK, spaceBefore=19, spaceAfter=7, keepWithNext=True),
    "h3": st("h3", fontName="Helvetica-Bold", fontSize=11, leading=15.5,
             textColor=INK, spaceBefore=12, spaceAfter=5, keepWithNext=True),
    "body": st("body", spaceAfter=8.5),
    "bullet": st("bullet", leftIndent=13, spaceAfter=4.5),
    "quote": st("quote", leftIndent=12, textColor=MUTED, fontName="Helvetica-Oblique",
                spaceAfter=8),
    "cell": st("cell", fontSize=8.8, leading=12.6),
    "cellb": st("cellb", fontName="Helvetica-Bold", fontSize=8.8, leading=12.6,
                textColor=INK),
    "code": st("code", fontName="Courier", fontSize=8.6, leading=12.5,
               textColor=INK, leftIndent=10, spaceAfter=8),
    "small": st("small", fontSize=8.4, leading=12, textColor=MUTED, spaceAfter=7),
}


def inline(text: str) -> str:
    """Markdown inline -> reportlab markup. Order matters: code before emphasis."""
    text = text.translate(str.maketrans({
        "—": "-", "–": "-", "‑": "-", "−": "-", "’": "'", "‘": "'",
        "“": '"', "”": '"', "×": "x", "→": "->", "≤": "<=", "≥": ">=",
    }))
    text = (text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;"))
    text = re.sub(r"`([^`]+)`", r'<font face="Courier">\1</font>', text)
    text = re.sub(r"\*\*([^*]+)\*\*", r"<b>\1</b>", text)
    text = re.sub(r"(?<![*\w])\*([^*]+)\*(?![*\w])", r"<i>\1</i>", text)
    # [label](target) -> label, since a PDF reader cannot follow a repo-relative path
    text = re.sub(r"\[([^\]]+)\]\(([^)]+)\)", r"\1", text)
    text = text.replace("—", "—").replace("–", "–")
    return text


def table_from(rows):
    head, *rest = rows
    data = [[Paragraph(inline(c), S["cellb"]) for c in head]]
    for r in rest:
        data.append([Paragraph(inline(c), S["cell"]) for c in r])
    ncols = max(len(r) for r in data)
    for r in data:
        while len(r) < ncols:
            r.append(Paragraph("", S["cell"]))
    avail = 166 * mm
    # First column carries the label; give it more room when there are few columns.
    if ncols == 2:
        widths = [avail * 0.42, avail * 0.58]
    elif ncols == 3:
        widths = [avail * 0.30, avail * 0.35, avail * 0.35]
    else:
        widths = [avail / ncols] * ncols
    t = Table(data, colWidths=widths, hAlign="LEFT", repeatRows=1)
    t.setStyle(TableStyle([
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("TOPPADDING", (0, 0), (-1, -1), 5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
        ("LEFTPADDING", (0, 0), (-1, -1), 7),
        ("RIGHTPADDING", (0, 0), (-1, -1), 7),
        ("BACKGROUND", (0, 0), (-1, 0), PANEL),
        ("LINEBELOW", (0, 0), (-1, 0), 0.7, RULE),
        ("LINEBELOW", (0, 1), (-1, -2), 0.35, RULE),
        ("BOX", (0, 0), (-1, -1), 0.35, RULE),
    ]))
    return t


def parse(md: str):
    flow = []
    lines = md.split("\n")
    i = 0
    while i < len(lines):
        ln = lines[i]
        s = ln.strip()

        if not s:
            i += 1
            continue

        if s.startswith("```"):                      # fenced code
            i += 1
            buf = []
            while i < len(lines) and not lines[i].strip().startswith("```"):
                buf.append(lines[i])
                i += 1
            i += 1
            for b in buf:
                flow.append(KeepTogether([Paragraph(inline(b) or "&nbsp;", S["code"])]))
            continue

        if re.fullmatch(r"-{3,}|\*{3,}|_{3,}", s):   # horizontal rule
            flow.append(Spacer(1, 5))
            flow.append(Table([[""]], colWidths=[166 * mm], rowHeights=[0.5],
                              style=TableStyle([("LINEABOVE", (0, 0), (-1, 0), 0.5, RULE)])))
            flow.append(Spacer(1, 5))
            i += 1
            continue

        if s.startswith("|"):                         # table
            rows = []
            while i < len(lines) and lines[i].strip().startswith("|"):
                raw = lines[i].strip().strip("|")
                if not re.fullmatch(r"[\s|:\-]+", raw):
                    rows.append([c.strip() for c in raw.split("|")])
                i += 1
            if rows:
                flow.append(table_from(rows))
                flow.append(Spacer(1, 9))
            continue

        m = re.match(r"(#{1,3})\s+(.*)", s)
        if m:
            lvl = len(m.group(1))
            heading = inline(m.group(2))
            if lvl == 2 and heading == "Candidate milestones to scope":
                flow.append(PageBreak())
            flow.append(KeepTogether([Paragraph(heading, S[f"h{lvl}"])]))
            i += 1
            continue

        if s.startswith("> "):
            flow.append(KeepTogether([Paragraph(inline(s[2:]), S["quote"])]))
            i += 1
            continue

        m = re.match(r"(?:[-*]|\d+\.)\s+(.*)", s)
        if m:
            body = m.group(1)
            # checklist markers read as literal brackets otherwise
            body = re.sub(r"^\[[ xX]\]\s*", "", body)
            flow.append(KeepTogether([Paragraph("-&nbsp;&nbsp;" + inline(body), S["bullet"])]))
            i += 1
            continue

        if s.startswith("*") and s.endswith("*") and len(s) > 2:
            flow.append(Paragraph(inline(s), S["small"]))
            i += 1
            continue

        # paragraph: join continuation lines
        buf = [s]
        i += 1
        while i < len(lines):
            nxt = lines[i].strip()
            if (not nxt or nxt.startswith(("#", "|", ">", "-", "*", "```"))
                    or re.match(r"\d+\.\s", nxt)):
                break
            buf.append(nxt)
            i += 1
        flow.append(KeepTogether([Paragraph(inline(" ".join(buf)), S["body"])]))
    return flow


def footer_for(label):
    def draw(canvas, doc):
        canvas.saveState()
        canvas.setFont("Helvetica", 7.2)
        canvas.setFillColor(MUTED)
        canvas.drawString(22 * mm, 13 * mm, label)
        canvas.drawRightString(188 * mm, 13 * mm, str(canvas.getPageNumber()))
        canvas.setStrokeColor(RULE)
        canvas.setLineWidth(0.35)
        canvas.line(22 * mm, 17 * mm, 188 * mm, 17 * mm)
        canvas.restoreState()
    return draw


def build(src_name, out_name, title):
    md = (SRC / src_name).read_text()
    # The H1 becomes the PDF title; drop it from the body to avoid repeating it.
    md = re.sub(r"^#\s+.*\n", "", md, count=1)
    story = [Paragraph(title, S["h1"]), Spacer(1, 3)]
    story += parse(md)
    OUT.mkdir(parents=True, exist_ok=True)
    path = OUT / out_name
    doc = BaseDocTemplate(
        str(path), pagesize=A4,
        leftMargin=22 * mm, rightMargin=22 * mm,
        topMargin=20 * mm, bottomMargin=22 * mm,
        title=title, author="PerpsX", subject="PerpsX fundraising",
    )
    frame = Frame(doc.leftMargin, doc.bottomMargin, doc.width, doc.height, id="main")
    doc.addPageTemplates([PageTemplate(id="all", frames=[frame],
                                       onPage=footer_for(title))])
    doc.build(story)
    return path


if __name__ == "__main__":
    for src, out, title in DOCS:
        p = build(src, out, title)
        print(f"  {p.relative_to(ROOT)}  ({p.stat().st_size // 1024} KB)")

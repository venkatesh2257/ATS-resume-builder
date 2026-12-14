import io
from docx import Document
from docx.shared import Pt, Inches, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from reportlab.lib.pagesizes import letter
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib import colors

def export_docx(resume: dict) -> bytes:
    """Generate a clean, professional Word document from resume data."""
    doc = Document()
    
    # Page setup
    for section in doc.sections:
        section.top_margin = Inches(0.8)
        section.bottom_margin = Inches(0.8)
        section.left_margin = Inches(0.8)
        section.right_margin = Inches(0.8)

    # Styles setup
    style_normal = doc.styles['Normal']
    font = style_normal.font
    font.name = 'Arial'
    font.size = Pt(10.5)
    font.color.rgb = RGBColor(0x33, 0x33, 0x33)

    personal = resume.get("personalInfo", {})
    
    # 👤 Header (Name)
    name_p = doc.add_paragraph()
    name_p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    name_run = name_p.add_run(personal.get("fullName", "Name"))
    name_run.bold = True
    name_run.font.size = Pt(22)
    name_run.font.color.rgb = RGBColor(0x1a, 0x36, 0x5d)  # Navy

    # ✉️ Contact Info Line
    contact_parts = []
    if personal.get("email"): contact_parts.append(personal["email"])
    if personal.get("phone"): contact_parts.append(personal["phone"])
    if personal.get("location"): contact_parts.append(personal["location"])
    if personal.get("living"): contact_parts.append(f"Living: {personal['living']}")
    if personal.get("native"): contact_parts.append(f"Native: {personal['native']}")
    
    if contact_parts:
        contact_p = doc.add_paragraph()
        contact_p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        contact_p.paragraph_format.space_after = Pt(4)
        run = contact_p.add_run("  |  ".join(contact_parts))
        run.font.size = Pt(9.5)
        run.font.color.rgb = RGBColor(0x71, 0x80, 0x96)

    # 🔗 Links Line
    link_parts = []
    if personal.get("linkedin"): link_parts.append(personal["linkedin"])
    if personal.get("github"): link_parts.append(personal["github"])
    if personal.get("website"): link_parts.append(personal["website"])
    
    if link_parts:
        links_p = doc.add_paragraph()
        links_p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        links_p.paragraph_format.space_after = Pt(12)
        run = links_p.add_run("  |  ".join(link_parts))
        run.font.size = Pt(9)
        run.font.color.rgb = RGBColor(0x2b, 0x6c, 0xb0)

    def add_section_heading(title: str):
        p = doc.add_paragraph()
        p.paragraph_format.space_before = Pt(14)
        p.paragraph_format.space_after = Pt(4)
        p.paragraph_format.keep_with_next = True
        run = p.add_run(title.upper())
        run.bold = True
        run.font.size = Pt(11.5)
        run.font.color.rgb = RGBColor(0x1a, 0x36, 0x5d)

    # 📝 Summary
    if resume.get("summary"):
        add_section_heading("Professional Summary")
        p = doc.add_paragraph(resume["summary"])
        p.paragraph_format.space_after = Pt(8)

    # 💼 Experience
    if resume.get("experience"):
        add_section_heading("Work Experience")
        for exp in resume["experience"]:
            # Title & Company
            p = doc.add_paragraph()
            p.paragraph_format.space_before = Pt(6)
            p.paragraph_format.space_after = Pt(2)
            p.paragraph_format.keep_with_next = True
            
            role = f"{exp.get('position', 'Position')} - {exp.get('company', 'Company')}"
            run_role = p.add_run(role)
            run_role.bold = True
            
            # Date Range
            dates = []
            if exp.get("startDate"): dates.append(exp["startDate"])
            if exp.get("endDate"): dates.append(exp["endDate"])
            elif exp.get("current"): dates.append("Present")
            
            if dates:
                date_str = f"  ({'-'.join(dates)})"
                run_date = p.add_run(date_str)
                run_date.italic = True
                run_date.font.color.rgb = RGBColor(0x71, 0x80, 0x96)

            if exp.get("location"):
                loc_p = doc.add_paragraph()
                loc_p.paragraph_format.space_after = Pt(2)
                loc_run = loc_p.add_run(exp["location"])
                loc_run.italic = True
                loc_run.font.size = Pt(9.5)

            # Bullet points
            for resp in exp.get("responsibilities", []):
                bp = doc.add_paragraph(style='List Bullet')
                bp.paragraph_format.space_after = Pt(2)
                bp.add_run(resp)

    # 🎓 Education
    if resume.get("education"):
        add_section_heading("Education")
        for edu in resume["education"]:
            p = doc.add_paragraph()
            p.paragraph_format.space_before = Pt(4)
            p.paragraph_format.space_after = Pt(2)
            
            degree_str = f"{edu.get('degree', 'Degree')} in {edu.get('field', 'Field')}"
            run_deg = p.add_run(degree_str)
            run_deg.bold = True
            
            inst_str = f" | {edu.get('institution', 'Institution')}"
            run_inst = p.add_run(inst_str)
            
            meta = []
            if edu.get("graduationDate"): meta.append(edu["graduationDate"])
            if edu.get("gpa"): meta.append(f"GPA: {edu['gpa']}")
            
            if meta:
                meta_str = f" ({' | '.join(meta)})"
                run_meta = p.add_run(meta_str)
                run_meta.italic = True
                run_meta.font.color.rgb = RGBColor(0x71, 0x80, 0x96)

    # 🛠️ Skills
    if resume.get("skills"):
        add_section_heading("Skills")
        for skill in resume["skills"]:
            p = doc.add_paragraph()
            p.paragraph_format.space_after = Pt(4)
            cat_run = p.add_run(f"{skill.get('category', 'Skills')}: ")
            cat_run.bold = True
            
            skills_str = ", ".join(skill.get("skills", []))
            p.add_run(skills_str)

    buffer = io.BytesIO()
    doc.save(buffer)
    return buffer.getvalue()

def export_pdf(resume: dict) -> bytes:
    """Generate a clean, layout-preserving PDF using ReportLab flowables."""
    buffer = io.BytesIO()
    doc = SimpleDocTemplate(
        buffer,
        pagesize=letter,
        rightMargin=54,
        leftMargin=54,
        topMargin=54,
        bottomMargin=54
    )

    styles = getSampleStyleSheet()
    
    # Custom Styles
    style_name = ParagraphStyle(
        'ResumeName',
        parent=styles['Heading1'],
        fontName='Helvetica-Bold',
        fontSize=20,
        leading=24,
        alignment=1, # Center
        textColor=colors.HexColor('#1a365d')
    )
    
    style_contact = ParagraphStyle(
        'ResumeContact',
        parent=styles['Normal'],
        fontName='Helvetica',
        fontSize=9,
        leading=12,
        alignment=1, # Center
        textColor=colors.HexColor('#4a5568')
    )
    
    style_links = ParagraphStyle(
        'ResumeLinks',
        parent=styles['Normal'],
        fontName='Helvetica',
        fontSize=8.5,
        leading=11,
        alignment=1, # Center
        textColor=colors.HexColor('#2b6cb0')
    )

    style_heading = ParagraphStyle(
        'ResumeSectionHeading',
        parent=styles['Heading2'],
        fontName='Helvetica-Bold',
        fontSize=11,
        leading=14,
        textColor=colors.HexColor('#1a365d'),
        spaceBefore=12,
        spaceAfter=4,
        keepWithNext=True
    )

    style_body = ParagraphStyle(
        'ResumeBody',
        parent=styles['Normal'],
        fontName='Helvetica',
        fontSize=9.5,
        leading=13,
        textColor=colors.HexColor('#2d3748'),
        spaceAfter=6
    )

    style_bullet = ParagraphStyle(
        'ResumeBullet',
        parent=styles['Normal'],
        fontName='Helvetica',
        fontSize=9,
        leading=12.5,
        textColor=colors.HexColor('#2d3748'),
        leftIndent=15,
        firstLineIndent=-10,
        spaceAfter=2
    )

    personal = resume.get("personalInfo", {})
    story = []

    # Header
    story.append(Paragraph(personal.get("fullName", "Name"), style_name))
    story.append(Spacer(1, 4))

    # Contact Info
    contact_parts = []
    if personal.get("email"): contact_parts.append(personal["email"])
    if personal.get("phone"): contact_parts.append(personal["phone"])
    if personal.get("location"): contact_parts.append(personal["location"])
    if personal.get("living"): contact_parts.append(f"Living: {personal['living']}")
    if personal.get("native"): contact_parts.append(f"Native: {personal['native']}")
    
    if contact_parts:
        story.append(Paragraph(" &nbsp;|&nbsp; ".join(contact_parts), style_contact))
        story.append(Spacer(1, 2))

    # Links
    link_parts = []
    if personal.get("linkedin"): link_parts.append(personal["linkedin"])
    if personal.get("github"): link_parts.append(personal["github"])
    if personal.get("website"): link_parts.append(personal["website"])
    
    if link_parts:
        story.append(Paragraph(" &nbsp;|&nbsp; ".join(link_parts), style_links))
        
    story.append(Spacer(1, 10))

    def add_section_divider(title: str):
        story.append(Paragraph(title.upper(), style_heading))
        t = Table([['']], colWidths=[504])
        t.setStyle(TableStyle([
            ('LINEBELOW', (0,0), (-1,-1), 0.75, colors.HexColor('#cbd5e0')),
            ('BOTTOMPADDING', (0,0), (-1,-1), 0),
            ('TOPPADDING', (0,0), (-1,-1), 0),
        ]))
        story.append(t)
        story.append(Spacer(1, 6))

    # 📝 Summary
    if resume.get("summary"):
        add_section_divider("Professional Summary")
        story.append(Paragraph(resume["summary"], style_body))

    # 💼 Experience
    if resume.get("experience"):
        add_section_divider("Work Experience")
        for exp in resume["experience"]:
            role_text = f"<b>{exp.get('position', 'Position')}</b> - {exp.get('company', 'Company')}"
            
            dates = []
            if exp.get("startDate"): dates.append(exp["startDate"])
            if exp.get("endDate"): dates.append(exp["endDate"])
            elif exp.get("current"): dates.append("Present")
            date_text = "-".join(dates) if dates else ""
            
            header_table = Table(
                [[Paragraph(role_text, style_body), Paragraph(f"<i>{date_text}</i>", ParagraphStyle('RightDate', parent=style_body, alignment=2))]], 
                colWidths=[380, 124]
            )
            header_table.setStyle(TableStyle([
                ('VALIGN', (0,0), (-1,-1), 'BOTTOM'),
                ('LEFTPADDING', (0,0), (-1,-1), 0),
                ('RIGHTPADDING', (0,0), (-1,-1), 0),
                ('BOTTOMPADDING', (0,0), (-1,-1), 0),
                ('TOPPADDING', (0,0), (-1,-1), 0),
            ]))
            story.append(header_table)

            if exp.get("location"):
                story.append(Paragraph(f"<i>{exp['location']}</i>", ParagraphStyle('LocStyle', parent=style_body, fontSize=8.5, spaceAfter=2)))

            story.append(Spacer(1, 2))

            for resp in exp.get("responsibilities", []):
                story.append(Paragraph(f"&bull;&nbsp; {resp}", style_bullet))
                
            story.append(Spacer(1, 4))

    # 🎓 Education
    if resume.get("education"):
        add_section_divider("Education")
        for edu in resume["education"]:
            deg_text = f"<b>{edu.get('degree', 'Degree')} in {edu.get('field', 'Field')}</b>"
            inst_text = f"{edu.get('institution', 'Institution')}"
            
            meta = []
            if edu.get("graduationDate"): meta.append(edu["graduationDate"])
            if edu.get("gpa"): meta.append(f"GPA: {edu['gpa']}")
            meta_text = " | ".join(meta) if meta else ""
            
            edu_table = Table(
                [[Paragraph(f"{deg_text}<br/>{inst_text}", style_body), Paragraph(f"<i>{meta_text}</i>", ParagraphStyle('RightEdu', parent=style_body, alignment=2))]],
                colWidths=[350, 154]
            )
            edu_table.setStyle(TableStyle([
                ('VALIGN', (0,0), (-1,-1), 'TOP'),
                ('LEFTPADDING', (0,0), (-1,-1), 0),
                ('RIGHTPADDING', (0,0), (-1,-1), 0),
                ('BOTTOMPADDING', (0,0), (-1,-1), 0),
                ('TOPPADDING', (0,0), (-1,-1), 0),
            ]))
            story.append(edu_table)
            story.append(Spacer(1, 4))

    # 🛠️ Skills
    if resume.get("skills"):
        add_section_divider("Skills")
        for skill in resume["skills"]:
            skills_str = ", ".join(skill.get("skills", []))
            skill_text = f"<b>{skill.get('category', 'Skills')}:</b> {skills_str}"
            story.append(Paragraph(skill_text, style_body))

    doc.build(story)
    return buffer.getvalue()

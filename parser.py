import re
import uuid
import io
from pypdf import PdfReader
from docx import Document

NAME_EXCLUDE_KEYWORDS = [
    'github', 'actions', 'resume', 'curriculum', 'vitae', 'experience', 'education', 
    'skills', 'projects', 'summary', 'profile', 'work', 'bitrise', 'jenkins', 'docker', 
    'kubernetes', 'aws', 'gcp', 'azure', 'developer', 'engineer', 'manager', 'consultant', 
    'intern', 'analyst', 'designer', 'solutions', 'techno', 'it', 'university', 'college',
    'school', 'institute', 'management', 'google', 'microsoft', 'amazon', 'netflix', 'facebook'
]

def generate_id():
    return uuid.uuid4().hex[:10]

def clean_extracted_text(text: str) -> str:
    """Normalize whitespace and format lines, preserving structure."""
    lines = []
    for line in text.split('\n'):
        cleaned = re.sub(r'[ \t]+', ' ', line).strip()
        if cleaned:
            lines.append(cleaned)
    return '\n'.join(lines)

def extract_name_from_line(line: str) -> str:
    """Helper to extract names from candidate line segments."""
    parts = [p.strip() for p in re.split(r'[|•§ï#,\-]', line) if p.strip()]
    for part in parts:
        words = part.split()
        if (2 <= len(words) <= 4 and 
            all(w[0].isupper() and w.isalpha() for w in words) and
            '@' not in part and
            'http' not in part.lower() and
            'resume' not in part.lower()):
            
            contains_excluded = any(kw in part.lower() for kw in NAME_EXCLUDE_KEYWORDS)
            if not contains_excluded:
                return part
    return ''

def extract_contact_info(text: str) -> dict:
    """Extract contact information with email substring filters."""
    email_pattern = r'[\w.-]+@[\w.-]+\.\w+'
    phone_pattern = r'(?:\+\d{1,2}\s?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}'
    linkedin_pattern = r'linkedin\.com/in/[\w-]+'
    github_pattern = r'github\.com/[\w-]+'
    website_pattern = r'(?:https?://)?(?:www\.)?[a-zA-Z0-9-]+\.[a-zA-Z]{2,}(?:/\S*)?'

    email_match = re.search(email_pattern, text)
    email = email_match.group(0) if email_match else ''

    phone_match = re.search(phone_pattern, text)
    phone = phone_match.group(0) if phone_match else ''

    linkedin_match = re.search(linkedin_pattern, text, re.IGNORECASE)
    linkedin = linkedin_match.group(0) if linkedin_match else ''

    github_match = re.search(github_pattern, text, re.IGNORECASE)
    github = github_match.group(0) if github_match else ''

    website = ''
    website_matches = re.findall(website_pattern, text)
    for match in website_matches:
        cleaned_match = match.strip().lower()
        if email and cleaned_match in email.lower():
            continue
        if any(d in cleaned_match for d in ['gmail.com', 'yahoo.com', 'outlook.com', 'hotmail.com', 'icloud.com']):
            continue
        if 'linkedin.com' in cleaned_match or 'github.com' in cleaned_match:
            continue
        website = match
        break

    return {
        "email": email,
        "phone": phone,
        "linkedin": linkedin,
        "github": github,
        "website": website
    }

def parse_education_line(line: str) -> dict | None:
    """Attempt to parse a line containing education credentials."""
    year_range_regex = r'\b((?:19|20)\d{2})\s*[-–]\s*((?:19|20)\d{2}|Present)\b'
    single_year_regex = r'\b((?:19|20)\d{2})\b'
    
    date_range = ''
    range_match = re.search(year_range_regex, line)
    if range_match:
        date_range = range_match.group(0)
    else:
        year_matches = re.findall(single_year_regex, line)
        if year_matches:
            date_range = year_matches[-1]

    gpa = ''
    gpa_match = re.search(r'\b(?:gpa:?\s*)?([0-9.]+\s*/\s*[0-9.]+)\b', line, re.IGNORECASE) or \
                re.search(r'\b(?:gpa:?\s*)?([0-9.]+)\b', line, re.IGNORECASE)
    if gpa_match:
        gpa = gpa_match.group(1) or gpa_match.group(0)

    clean_text = line
    clean_text = re.sub(year_range_regex, '', clean_text)
    clean_text = re.sub(single_year_regex, '', clean_text)
    clean_text = re.sub(r'\(.*?gpa.*?\)', '', clean_text, flags=re.IGNORECASE)
    clean_text = re.sub(r'gpa:?\s*[0-9./]+', '', clean_text, flags=re.IGNORECASE)
    clean_text = re.sub(r'\(\s*\)', '', clean_text)
    clean_text = clean_text.strip()

    if len(clean_text) < 5:
        return None

    degree = 'Degree'
    institution = clean_text
    field = 'General Studies'

    degree_keywords = ['bachelor', 'master', 'phd', 'b.tech', 'b.s.', 'm.s.', 'bieap', 'cbse', 'diploma', 'school']
    matched_degree = next((k for k in degree_keywords if k in clean_text.lower()), None)
    if matched_degree:
        if matched_degree == 'cbse':
            degree = 'High School'
            field = 'CBSE'
        elif matched_degree == 'bieap':
            degree = 'Intermediate'
            field = 'BIEAP'
        else:
            degree = matched_degree.capitalize()

    at_split = re.split(r'\s+at\s+', clean_text, flags=re.IGNORECASE)
    if len(at_split) > 1:
        degree = at_split[0].strip()
        institution = at_split[1].strip()
    else:
        univ_match = re.search(r'.*(?:University|School|College).*', clean_text, re.IGNORECASE)
        if univ_match:
            institution = univ_match.group(0).strip()

    in_split = re.split(r'\s+in\s+', degree, flags=re.IGNORECASE)
    if len(in_split) > 1:
        degree = in_split[0].strip()
        field = in_split[1].strip()

    return {
        "id": generate_id(),
        "institution": institution or 'Institution',
        "degree": degree or 'Degree',
        "field": field or 'Field of study',
        "graduationDate": date_range,
        "gpa": gpa
    }

def fallback_structured_parse(text: str) -> dict:
    """Analyze document structure and extract sections using a fallback layout parser."""
    lines = [line.strip() for line in text.split('\n') if line.strip()]
    contacts = extract_contact_info(text)
    
    possible_name = ''
    for line in lines[:5]:
        name_part = extract_name_from_line(line)
        if name_part:
            possible_name = name_part
            break

    experiences = []
    educations = []
    skills_list = []
    parsed_summary = ''

    current_section = ''
    current_exp = None

    for line in lines:
        lower_line = line.lower()

        if lower_line in ['summary', 'professional summary', 'profile', 'about me']:
            current_section = 'SUMMARY'
            continue
        elif lower_line in ['work experience', 'experience', 'employment history', 'professional experience']:
            current_section = 'EXPERIENCE'
            continue
        elif lower_line in ['education', 'academic history', 'credentials']:
            current_section = 'EDUCATION'
            continue
        elif lower_line in ['skills', 'technical skills', 'key skills']:
            current_section = 'SKILLS'
            continue
        elif lower_line in ['projects', 'personal projects', 'academic projects']:
            current_section = 'PROJECTS'
            continue

        if current_section == 'SUMMARY':
            if len(parsed_summary) < 500:
                parsed_summary += (" " if parsed_summary else "") + line
        elif current_section == 'SKILLS':
            if ':' in line:
                parts = line.split(':', 1)
                category = parts[0].strip()
                skills = [s.strip() for s in parts[1].split(',') if s.strip()]
                if category and skills:
                    skills_list.append({
                        "id": generate_id(),
                        "category": category,
                        "skills": skills
                    })
        elif current_section == 'EDUCATION':
            edu = parse_education_line(line)
            if edu:
                educations.append(edu)
        elif current_section in ['EXPERIENCE', 'PROJECTS']:
            is_bullet = line.startswith('•') or line.startswith('-') or line.startswith('*') or line.startswith('–')
            
            if is_bullet:
                if current_exp:
                    resp = re.sub(r'^[•\-*\–]\s*', '', line).strip()
                    if resp:
                        current_exp["responsibilities"].append(resp)
            else:
                date_range_regex = r'\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec|January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{4}\b|\b\d{4}\s*[-–]\s*(?:\d{4}|Present)\b'
                has_date = re.search(date_range_regex, line, re.IGNORECASE)
                
                if has_date or '-' in line or '|' in line:
                    if current_exp:
                        experiences.append(current_exp)
                    
                    position = 'Position'
                    company = 'Company'
                    date_range = ''
                    
                    date_match = re.search(r'\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec|January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{4}\s*[-–]\s*(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec|January|February|March|April|May|June|July|August|September|October|November|December)?\s*(?:\d{4}|Present|Aug 2024|Dec 2024)?\b', line, re.IGNORECASE) or \
                                 re.search(r'\b\d{4}\s*[-–]\s*(?:\d{4}|Present)\b', line)
                    if date_match:
                        date_range = date_match.group(0)

                    header_text = line
                    if date_range:
                        header_text = header_text.replace(date_range, '').strip()
                    
                    header_text = re.sub(r'^[|•\-\*\–\s]+|[|•\-\*\–\s]+$', '', header_text).strip()
                    
                    separators = [r'\s+-\s+', r'\s+–\s+', r'\s+\|\s+', r'\s+at\s+']
                    matched_sep = next((sep for sep in separators if re.search(sep, header_text, re.IGNORECASE)), None)
                    if matched_sep:
                        parts = re.split(matched_sep, header_text, maxsplit=1, flags=re.IGNORECASE)
                        position = parts[0].strip()
                        company = parts[1].strip()
                    else:
                        position = header_text

                    start_date = 'Date'
                    end_date = ''
                    is_current = False
                    if date_range:
                        date_parts = re.split(r'[-–]', date_range)
                        start_date = date_parts[0].strip()
                        if len(date_parts) > 1:
                            end_date = date_parts[1].strip()
                            if end_date.lower() == 'present':
                                is_current = True

                    current_exp = {
                        "id": generate_id(),
                        "company": company,
                        "position": position,
                        "startDate": start_date,
                        "endDate": end_date,
                        "current": is_current,
                        "responsibilities": []
                    }
                elif current_exp and len(line) > 10:
                    current_exp["responsibilities"].append(line)

    if current_exp:
        experiences.append(current_exp)

    return {
        "personalInfo": {
            "fullName": possible_name.strip() or 'Resume Uploaded - Please Enter Name',
            "email": contacts["email"] or 'resume@example.com',
            "phone": contacts["phone"] or 'Please enter your phone',
            "location": '',
            "linkedin": contacts["linkedin"],
            "github": contacts["github"],
            "website": contacts["website"],
            "living": '',
            "native": ''
        },
        "summary": parsed_summary or 'Please enter your professional summary',
        "experience": experiences,
        "education": educations,
        "skills": skills_list if skills_list else [{
            "id": generate_id(),
            "category": 'Technical Skills',
            "skills": ['Please add your skills']
        }]
    }

def parse_pdf_to_text(file_bytes: bytes) -> str:
    """Read a PDF file and extract its text content."""
    pdf_file = io.BytesIO(file_bytes)
    reader = PdfReader(pdf_file)
    text = ""
    for page in reader.pages:
        page_text = page.extract_text()
        if page_text:
            text += page_text + "\n"
    return clean_extracted_text(text)

def parse_docx_to_text(file_bytes: bytes) -> str:
    """Read a DOCX file and extract its text content."""
    docx_file = io.BytesIO(file_bytes)
    doc = Document(docx_file)
    text = ""
    for para in doc.paragraphs:
        if para.text:
            text += para.text + "\n"
    for table in doc.tables:
        for row in table.rows:
            row_text = " | ".join(cell.text.strip() for cell in row.cells if cell.text.strip())
            if row_text:
                text += row_text + "\n"
    return clean_extracted_text(text)

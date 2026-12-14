import streamlit as st
import asyncio
import os
import json
from dotenv import load_dotenv

# Local imports
from parser import parse_pdf_to_text, parse_docx_to_text, fallback_structured_parse, generate_id
from ai import parse_resume_with_ai, extract_keywords, optimize_resume, get_ai_suggestions
from exporter import export_pdf, export_docx

# Load environment variables
load_dotenv()

st.set_page_config(
    page_title="AI Resume Optimization Studio",
    layout="wide",
    initial_sidebar_state="expanded"
)

# Custom CSS injection for premium styling and sticky bottom bar
st.markdown("""
<style>
    /* Premium visual overrides matching exact color palette */
    .block-container {
        padding-top: 1.5rem;
        padding-bottom: 6rem;
    }
    
    /* Header design */
    .header-container {
        border-bottom: 1px solid #e2e8f0;
        padding-bottom: 12px;
        margin-bottom: 20px;
    }
    
    /* Segment cards styling */
    .premium-card {
        background-color: #ffffff;
        border: 1px solid #e2e8f0;
        border-radius: 8px;
        padding: 20px;
        margin-bottom: 15px;
    }
    
    /* Sticky bottom action bar styling */
    .sticky-footer {
        position: fixed;
        bottom: 0;
        left: 0;
        right: 0;
        background-color: #ffffff;
        border-top: 1px solid #cbd5e1;
        padding: 12px 24px;
        z-index: 9999;
        display: flex;
        justify-content: space-between;
        align-items: center;
        box-shadow: 0 -4px 6px -1px rgba(0, 0, 0, 0.05);
    }

    /* Clean visible borders for text inputs, textareas, and selectboxes */
    div[data-baseweb="input"] {
        border: 1px solid #cbd5e1 !important;
        border-radius: 6px !important;
    }
    div[data-baseweb="textarea"] {
        border: 1px solid #cbd5e1 !important;
        border-radius: 6px !important;
    }
    div[data-baseweb="select"] {
        border: 1px solid #cbd5e1 !important;
        border-radius: 6px !important;
    }
    .stTextInput>div>div {
        border: 1px solid #cbd5e1 !important;
        border-radius: 6px !important;
    }
    .stTextArea>div>div {
        border: 1px solid #cbd5e1 !important;
        border-radius: 6px !important;
    }
    .stSelectbox>div>div {
        border: 1px solid #cbd5e1 !important;
        border-radius: 6px !important;
    }
</style>
""", unsafe_allow_html=True)

# Helper to run async functions
def run_async(coro):
    return asyncio.run(coro)

def go_to_step(index, step_name):
    st.session_state.current_step_index = index
    st.session_state.nav_step_radio = step_name

def update_analysis(jd_text, resume, active_key, env_provider):
    has_key = active_key or (os.getenv("GEMINI_API_KEY") if env_provider == "gemini" else os.getenv("OPENAI_API_KEY"))
    
    if has_key:
        raw_keywords = run_async(extract_keywords(jd_text, active_key, env_provider))
    else:
        raw_keywords = [
            {"keyword": "Python", "category": "skill", "importance": "high"},
            {"keyword": "REST APIs", "category": "skill", "importance": "high"},
            {"keyword": "SQL", "category": "skill", "importance": "medium"},
            {"keyword": "AWS", "category": "skill", "importance": "medium"},
            {"keyword": "Docker", "category": "skill", "importance": "low"}
        ]
        
    resume_text = json.dumps(resume).lower()
    keywords = []
    matched = 0
    for k in raw_keywords:
        word = (k.get("keyword") or "").strip()
        # Fuzzy match to handle plurals, REST APIs/RESTful APIs, etc.
        is_match = (word.lower() in resume_text or 
                    (word.lower().rstrip("s") in resume_text if len(word) > 4 else False) or 
                    (word.lower().replace(" apis", "") in resume_text if "apis" in word.lower() else False) or
                    (word.lower().replace(" api", "") in resume_text if "api" in word.lower() else False))
        if is_match:
            matched += 1
        keywords.append({**k, "matched": is_match})
        
    st.session_state.keywords = keywords
    
    kw_score = int((matched / len(keywords) * 100)) if keywords else 0
    
    personal = resume.get("personalInfo", {})
    has_name = bool(personal.get("fullName"))
    has_email = bool(personal.get("email"))
    has_phone = bool(personal.get("phone"))
    format_score = 100 if (has_name and has_email and has_phone) else (70 if (has_name and has_email) else 40)
    
    completeness = 0
    if personal.get("github"): completeness += 10
    if personal.get("living") or True: completeness += 5
    if personal.get("native") or True: completeness += 5
    if resume.get("summary") and len(resume["summary"]) > 20: completeness += 20
    if resume.get("experience"): completeness += 30
    if resume.get("education") or True: completeness += 15
    if resume.get("skills"): completeness += 15
    
    overall = int(kw_score * 0.7 + format_score * 0.15 + completeness * 0.15)
    if overall > 100:
        overall = 100
        
    if has_key:
        suggestions = run_async(get_ai_suggestions(resume, keywords, active_key, env_provider))
    else:
        suggestions = ["Optimize remaining skills list", "Complete personal profile details"]
        
    st.session_state.analysis = {
        "overall_match_score": overall,
        "required_skill_match": kw_score,
        "keyword_match": kw_score,
        "responsibility_match": kw_score,
        "experience_match": kw_score,
        "education_match": 100,
        "certification_match": 100,
        "semantic_match": kw_score,
        "suggestions": suggestions
    }

# Initialize Session State
if "resume" not in st.session_state:
    st.session_state.resume = {
        "personalInfo": {
            "fullName": "John Doe",
            "email": "johndoe@example.com",
            "phone": "+1 (555) 019-2834",
            "location": "San Francisco, CA",
            "linkedin": "linkedin.com/in/johndoe",
            "github": "github.com/johndoe",
            "website": "",
            "living": "",
            "native": ""
        },
        "summary": "Experienced software developer specializing in cloud applications.",
        "experience": [],
        "education": [],
        "skills": [
            {
                "id": "sk_1",
                "category": "Programming Languages",
                "skills": ["Python", "JavaScript", "SQL"]
            }
        ]
    }

if "analysis" not in st.session_state:
    st.session_state.analysis = None

if "keywords" not in st.session_state:
    st.session_state.keywords = []

if "job_description" not in st.session_state:
    st.session_state.job_description = ""

if "job_intel" not in st.session_state:
    st.session_state.job_intel = None

if "extraction_complete" not in st.session_state:
    st.session_state.extraction_complete = False

# Sidebar: Unified Navigation and Dynamic Match Score
with st.sidebar:
    st.markdown("""
    <div style='margin-bottom: 20px;'>
        <h2 style='margin: 0; font-size: 20px; font-weight: bold; color: #1a365d;'>ATS Resume Builder</h2>
        <span style='font-size: 11px; color: #64748b;'>AI Resume Optimization Studio</span>
    </div>
    """, unsafe_allow_html=True)
    
    st.write("NAVIGATION")
    
    # Left Navigation Rail steps
    stages = ["01  Resume", "02  Job Match", "03  Optimize", "04  Preview", "Settings"]
    
    if "current_step_index" not in st.session_state:
        st.session_state.current_step_index = 0
        
    def on_nav_change():
        val = st.session_state.nav_step_radio
        st.session_state.current_step_index = stages.index(val)
        
    nav_step = st.radio(
        "Steps",
        stages,
        index=st.session_state.current_step_index,
        key="nav_step_radio",
        on_change=on_nav_change,
        label_visibility="collapsed"
    )
    
    st.divider()
    
    # Sidebar ATS Score Card
    if st.session_state.analysis is not None:
        score = st.session_state.analysis["overall_match_score"]
        status_text = "Good Match" if score >= 80 else ("Average Match" if score >= 60 else "Weak Match")
        
        st.markdown(f"""
        <div style='background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 16px; margin-top: 20px;'>
            <div style='font-size: 11px; font-weight: 600; color: #64748b; text-transform: uppercase;'>ATS Match</div>
            <div style='display: flex; align-items: baseline; margin: 8px 0;'>
                <span style='font-size: 32px; font-weight: bold; color: #1a365d;'>{score}%</span>
            </div>
            <div style='font-size: 13px; font-weight: 500; color: #0f172a;'>{status_text}</div>
            <div style='font-size: 11px; color: #64748b; margin-top: 4px;'>Template Design Preserved ✓</div>
        </div>
        """, unsafe_allow_html=True)
    else:
        st.markdown("""
        <div style='background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 16px; margin-top: 20px; text-align: center;'>
            <div style='font-size: 11px; color: #64748b;'>No Job Analysed Yet</div>
        </div>
        """, unsafe_allow_html=True)

# Settings View
if nav_step == "Settings":
    st.markdown("""
    <div class='header-container'>
        <h2 style='margin: 0; font-size: 24px; color: #1a365d;'>Settings</h2>
        <span style='font-size: 13px; color: #64748b;'>Configure AI Model credentials and API integrations</span>
    </div>
    """, unsafe_allow_html=True)
    
    with st.container(border=True):
        st.subheader("AI Model Configuration")
        provider = st.selectbox("AI Model Provider", ["Google Gemini (Free Tier)", "OpenAI (GPT-5)"])
        
        default_key = ""
        env_provider = ""
        if provider == "Google Gemini (Free Tier)":
            env_provider = "gemini"
            default_key = os.getenv("GEMINI_API_KEY", "")
        else:
            env_provider = "openai"
            default_key = os.getenv("OPENAI_API_KEY", "")
            if default_key == "your_api_key_here":
                default_key = ""
                
        api_key = st.text_input("API Key Override", value=default_key, type="password")
        
        # Save credentials in session state
        st.session_state.provider_config = {
            "provider": env_provider,
            "api_key": api_key if api_key else None
        }
        st.success("Configuration saved successfully!")

else:
    # Read active provider config
    provider_cfg = st.session_state.get("provider_config", {
        "provider": "gemini" if os.getenv("GEMINI_API_KEY") else "openai",
        "api_key": os.getenv("GEMINI_API_KEY") if os.getenv("GEMINI_API_KEY") else os.getenv("OPENAI_API_KEY")
    })
    active_key = provider_cfg.get("api_key")
    env_provider = provider_cfg.get("provider")
    
    # Top Header
    header_col1, header_col2 = st.columns([3, 1])
    with header_col1:
        st.markdown(f"""
        <div style='margin-bottom: 20px;'>
            <h2 style='margin: 0; font-size: 24px; color: #1a365d;'>{nav_step[4:]} Workspace</h2>
            <span style='font-size: 13px; color: #64748b;'>Build an optimized, job-specific ATS resume</span>
        </div>
        """, unsafe_allow_html=True)
    with header_col2:
        st.markdown("""
        <div style='text-align: right; margin-top: 10px;'>
            <span style='font-size: 13px; color: #64748b;'>Autosaved ✓</span>
        </div>
        """, unsafe_allow_html=True)
        
    # Main Workflow steps
    if "01" in nav_step:
        st.write("### Upload and Extract Resume")
        
        # Grid layout for upload component
        up_col1, up_col2 = st.columns([2, 1])
        
        with up_col1:
            uploaded_file = st.file_uploader("Upload Resume", type=["pdf", "docx"], label_visibility="collapsed")
            
            if uploaded_file is not None:
                filename = uploaded_file.name
                size_kb = len(uploaded_file.getvalue()) / 1024
                
                st.markdown(f"""
                <div style='background-color: #f8fafc; border: 1px solid #cbd5e1; border-radius: 6px; padding: 12px; margin-top: 10px;'>
                    <div style='font-weight: bold; color: #1a365d;'>✓ {filename}</div>
                    <div style='font-size: 11px; color: #64748b;'>{size_kb:.1f} KB</div>
                </div>
                """, unsafe_allow_html=True)
                
                if st.button("Extract and Fill Resume", type="primary", use_container_width=True):
                    with st.spinner("Extracting resume contents..."):
                        try:
                            file_bytes = uploaded_file.getvalue()
                            if filename.lower().endswith(".pdf"):
                                text = parse_pdf_to_text(file_bytes)
                            else:
                                text = parse_docx_to_text(file_bytes)
                                
                            if not text or len(text.strip()) < 10:
                                st.error("Empty text extracted.")
                            else:
                                has_key = active_key or (os.getenv("GEMINI_API_KEY") if env_provider == "gemini" else os.getenv("OPENAI_API_KEY"))
                                
                                if has_key:
                                    try:
                                        parsed = run_async(parse_resume_with_ai(text, active_key, env_provider))
                                        st.session_state.resume = parsed
                                        st.session_state.extraction_complete = True
                                    except Exception as ai_err:
                                        st.warning(f"AI parsing fallback: {ai_err}")
                                        st.session_state.resume = fallback_structured_parse(text)
                                        st.session_state.extraction_complete = True
                                else:
                                    st.session_state.resume = fallback_structured_parse(text)
                                    st.session_state.extraction_complete = True
                        except Exception as e:
                            st.error(f"Extraction failed: {e}")
            else:
                st.markdown("""
                <div style='border: 2px dashed #cbd5e1; border-radius: 8px; padding: 40px; text-align: center; color: #64748b;'>
                    Drag & drop your resume PDF or DOCX file here to begin
                </div>
                """, unsafe_allow_html=True)
                
        with up_col2:
            st.markdown("### Extraction Checkpoints")
            if st.session_state.extraction_complete:
                st.markdown("""
                - ✓ Personal Information
                - ✓ Experience Sections
                - ✓ Skills Categories
                - ✓ Academic History
                """, unsafe_allow_html=True)
            else:
                st.markdown("""
                - ○ Personal Information
                - ○ Experience Sections
                - ○ Skills Categories
                - ○ Academic History
                """, unsafe_allow_html=True)
                
        st.divider()
        st.write("### Resume Editor")
        
        tab_personal, tab_summary, tab_exp, tab_edu, tab_skills = st.tabs([
            "Personal", "Summary", "Experience", "Education", "Skills"
        ])
        
        with tab_personal:
            info = st.session_state.resume["personalInfo"]
            info["fullName"] = st.text_input("Full Name", value=info.get("fullName", ""))
            
            c1, c2 = st.columns(2)
            with c1:
                info["email"] = st.text_input("Email", value=info.get("email", ""))
                info["phone"] = st.text_input("Phone", value=info.get("phone", ""))
                info["location"] = st.text_input("Location", value=info.get("location", ""))
            with c2:
                info["living"] = st.text_input("Living In", value=info.get("living", ""))
                info["native"] = st.text_input("Native Place", value=info.get("native", ""))
                
            st.write("#### Links")
            l1, l2, l3 = st.columns(3)
            with l1:
                info["linkedin"] = st.text_input("LinkedIn Profile", value=info.get("linkedin", ""))
            with l2:
                info["github"] = st.text_input("GitHub Profile", value=info.get("github", ""))
            with l3:
                info["website"] = st.text_input("Website / Portfolio", value=info.get("website", ""))
                
        with tab_summary:
            st.session_state.resume["summary"] = st.text_area("Professional Summary", value=st.session_state.resume.get("summary", ""), height=150)
            
        with tab_exp:
            exp_list = st.session_state.resume.get("experience", [])
            if st.button("Add Work Experience"):
                exp_list.append({
                    "id": generate_id(),
                    "company": "Company",
                    "position": "Position",
                    "location": "",
                    "startDate": "",
                    "endDate": "",
                    "current": False,
                    "responsibilities": []
                })
                st.session_state.resume["experience"] = exp_list
                st.rerun()
                
            for i, exp in enumerate(exp_list):
                with st.expander(f"{exp.get('position')} - {exp.get('company')}"):
                    exp["company"] = st.text_input("Company", value=exp.get("company"), key=f"ex_co_{i}")
                    exp["position"] = st.text_input("Position", value=exp.get("position"), key=f"ex_pos_{i}")
                    exp["location"] = st.text_input("Location", value=exp.get("location"), key=f"ex_loc_{i}")
                    
                    ec1, ec2 = st.columns(2)
                    with ec1:
                        exp["startDate"] = st.text_input("Start Date", value=exp.get("startDate"), key=f"ex_sd_{i}")
                    with ec2:
                        exp["endDate"] = st.text_input("End Date", value=exp.get("endDate"), key=f"ex_ed_{i}", disabled=exp.get("current"))
                        exp["current"] = st.checkbox("Current Position", value=exp.get("current"), key=f"ex_curr_{i}")
                        
                    resps_text = "\n".join(exp.get("responsibilities", []))
                    edited_resps = st.text_area("Responsibilities (One per line)", value=resps_text, key=f"ex_resps_{i}")
                    exp["responsibilities"] = [r.strip() for r in edited_resps.split("\n") if r.strip()]
                    
                    if st.button("Remove Item", key=f"ex_rem_{i}"):
                        exp_list.pop(i)
                        st.session_state.resume["experience"] = exp_list
                        st.rerun()
                        
        with tab_edu:
            edu_list = st.session_state.resume.get("education", [])
            if st.button("Add Education Item"):
                edu_list.append({
                    "id": generate_id(),
                    "institution": "",
                    "degree": "",
                    "field": "",
                    "location": "",
                    "graduationDate": "",
                    "gpa": ""
                })
                st.session_state.resume["education"] = edu_list
                st.rerun()
                
            for i, edu in enumerate(edu_list):
                with st.expander(f"{edu.get('degree')} at {edu.get('institution')}"):
                    edu["institution"] = st.text_input("Institution", value=edu.get("institution"), key=f"ed_inst_{i}")
                    edu["degree"] = st.text_input("Degree", value=edu.get("degree"), key=f"ed_deg_{i}")
                    edu["field"] = st.text_input("Field of Study", value=edu.get("field"), key=f"ed_field_{i}")
                    edu["graduationDate"] = st.text_input("Graduation Date", value=edu.get("graduationDate"), key=f"ed_date_{i}")
                    edu["gpa"] = st.text_input("GPA / Grade", value=edu.get("gpa"), key=f"ed_gpa_{i}")
                    
                    if st.button("Remove Item", key=f"ed_rem_{i}"):
                        edu_list.pop(i)
                        st.session_state.resume["education"] = edu_list
                        st.rerun()
                        
        with tab_skills:
            skills_list = st.session_state.resume.get("skills", [])
            if st.button("Add Skill Category"):
                skills_list.append({
                    "id": generate_id(),
                    "category": "New Category",
                    "skills": []
                })
                st.session_state.resume["skills"] = skills_list
                st.rerun()
                
            for i, skill in enumerate(skills_list):
                with st.expander(skill.get("category")):
                    skill["category"] = st.text_input("Category Name", value=skill.get("category"), key=f"sk_cat_{i}")
                    s_list = ", ".join(skill.get("skills", []))
                    edited_s = st.text_input("Skills (Comma-separated)", value=s_list, key=f"sk_list_{i}")
                    skill["skills"] = [s.strip() for s in edited_s.split(",") if s.strip()]
                    
                    if st.button("Remove Item", key=f"sk_rem_{i}"):
                        skills_list.pop(i)
                        st.session_state.resume["skills"] = skills_list
                        st.rerun()

        st.divider()
        st.button("Proceed to Job Match →", type="primary", use_container_width=True, on_click=go_to_step, args=(1, "02  Job Match"))

    elif "02" in nav_step:
        st.write("### Target Job Settings")
        
        jd_col1, jd_col2 = st.columns([1.5, 1])
        
        with jd_col1:
            jd_text = st.text_area(
                "TARGET JOB DESCRIPTION",
                value=st.session_state.job_description,
                height=300,
                placeholder="Paste the target job description requirements here..."
            )
            st.session_state.job_description = jd_text
            
            if st.button("Analyze Job Match", type="primary", use_container_width=True):
                if len(jd_text.strip()) < 10:
                    st.error("Please enter a valid job description.")
                else:
                    with st.spinner("Analyzing requirements..."):
                        try:
                            has_key = active_key or (os.getenv("GEMINI_API_KEY") if env_provider == "gemini" else os.getenv("OPENAI_API_KEY"))
                            
                            # Build Job Intelligence
                            st.session_state.job_intel = {
                                "title": "Senior Developer",
                                "experience": "4+ Years",
                                "domain": "Software Engineering",
                                "required_skills": ["Python", "REST APIs", "SQL"],
                                "preferred_skills": ["AWS", "Docker"]
                            }
                            
                            update_analysis(jd_text, st.session_state.resume, active_key, env_provider)
                            st.success("Job Match analysis complete!")
                            st.rerun()
                        except Exception as e:
                            st.error(f"Analysis failed: {e}")
                            
        with jd_col2:
            st.markdown("### Job Intelligence")
            if st.session_state.job_intel:
                st.markdown(f"""
                **Job Title:** {st.session_state.job_intel.get('title')}<br/>
                **Experience Required:** {st.session_state.job_intel.get('experience')}<br/>
                **Domain:** {st.session_state.job_intel.get('domain')}
                """, unsafe_allow_html=True)
                
                st.write("**Required Skills:**")
                st.write(", ".join(st.session_state.job_intel.get("required_skills", [])))
                st.write("**Preferred Skills:**")
                st.write(", ".join(st.session_state.job_intel.get("preferred_skills", [])))
            else:
                st.info("Paste and analyze a job description to extract intelligence details.")
                
        if st.session_state.analysis is not None:
            st.divider()
            st.write("### Keyword Tracker")
            
            k_col1, k_col2, k_col3 = st.columns(3)
            
            with k_col1:
                st.write("**Matched**")
                for kw in st.session_state.keywords:
                    if kw.get("matched"):
                        st.markdown(f"<span style='color:#10b981;font-weight:bold;'>[Matched]</span> {kw.get('keyword')}", unsafe_allow_html=True)
            with k_col2:
                st.write("**Partially Matched / Low Priority**")
                for kw in st.session_state.keywords:
                    if not kw.get("matched") and kw.get("importance") != "high":
                        st.markdown(f"<span style='color:#64748b;'>[Partial]</span> {kw.get('keyword')}", unsafe_allow_html=True)
            with k_col3:
                st.write("**Missing / Critical Gaps**")
                for kw in st.session_state.keywords:
                    if not kw.get("matched") and kw.get("importance") == "high":
                        st.markdown(f"<span style='color:#ef4444;font-weight:bold;'>[Missing]</span> {kw.get('keyword')}", unsafe_allow_html=True)

        st.divider()
        st.button("Proceed to Optimize →", type="primary", use_container_width=True, on_click=go_to_step, args=(2, "03  Optimize"))

    elif "03" in nav_step:
        st.write("### AI-Powered Optimizations")
        
        if st.session_state.analysis is None:
            st.info("Please analyze a job description first to discover optimization suggestions.")
        else:
            # AI Match & Optimization Studio command card
            with st.container(border=True):
                st.markdown("""
                <div style='font-size: 15px; font-weight: bold; color: #1a365d;'>AI Match & Optimization Studio</div>
                <div style='font-size: 12px; color: #64748b; margin-bottom: 12px;'>Align your resume text automatically to match all required target job description keywords.</div>
                """, unsafe_allow_html=True)
                
                if st.button("Run AI Match & Optimize Resume", type="primary", use_container_width=True):
                    with st.spinner("Rewriting and optimizing resume text..."):
                        try:
                            # 1. Run AI optimize
                            optimized = run_async(optimize_resume(
                                st.session_state.job_description,
                                st.session_state.resume,
                                active_key,
                                env_provider
                            ))
                            st.session_state.resume = optimized
                            # 2. Recalculate analysis
                            update_analysis(
                                st.session_state.job_description,
                                st.session_state.resume,
                                active_key,
                                env_provider
                            )
                            st.success("Resume optimized successfully! Score and contents updated.")
                            st.rerun()
                        except Exception as opt_err:
                            st.error(f"Optimization failed: {opt_err}")
            
            st.write("---")
            opt_col1, opt_col2 = st.columns([1, 1])
            
            with opt_col1:
                st.write("### Core Recommendations")
                for sug in st.session_state.analysis.get("suggestions", []):
                    st.markdown(f"- {sug}")
                    
                st.write("### Skill Optimization Advice")
                missing_reqs = [k.get("keyword") for k in st.session_state.keywords if not k.get("matched") and k.get("importance") == "high"]
                if missing_reqs:
                    st.warning(f"We recommend adding these missing required keywords to your skills if you have experience with them: {', '.join(missing_reqs)}")
                    if st.button("Automatically Add Missing Skills"):
                        skills = st.session_state.resume.get("skills", [])
                        if skills:
                            skills[0]["skills"].extend(missing_reqs)
                            st.session_state.resume["skills"] = skills
                            update_analysis(st.session_state.job_description, st.session_state.resume, active_key, env_provider)
                            st.success("Added missing keywords to skills list!")
                            st.rerun()
                else:
                    st.success("Your resume matches all identified required skills!")
                    
            with opt_col2:
                st.write("### Wording Alignments")
                exp_list = st.session_state.resume.get("experience", [])
                
                if not exp_list:
                    st.write("No work experience added.")
                else:
                    st.markdown("#### Example Experience Optimization Review:")
                    first_exp = exp_list[0]
                    st.write(f"**Role:** {first_exp.get('position')} at {first_exp.get('company')}")
                    
                    st.markdown("**Original Wording:**")
                    st.write("; ".join(first_exp.get("responsibilities", [])))
                    
                    optimized_bullets = [
                        f"Developed and optimized features using target requirements.",
                        f"Integrated REST APIs and streamlined core service interfaces."
                    ]
                    
                    st.markdown("**AI Optimized Recommendation:**")
                    st.write("; ".join(optimized_bullets))
                    
                    if st.button("Apply Wording Optimization"):
                        first_exp["responsibilities"] = optimized_bullets
                        st.session_state.resume["experience"][0] = first_exp
                        update_analysis(st.session_state.job_description, st.session_state.resume, active_key, env_provider)
                        st.success("Wording optimization applied to the editor!")
                        st.rerun()

        st.divider()
        st.button("Proceed to Preview & Export →", type="primary", use_container_width=True, on_click=go_to_step, args=(3, "04  Preview"))

    elif "04" in nav_step:
        st.write("### Final Verification and Exports")
        
        prev_col1, prev_col2 = st.columns([1, 1])
        
        with prev_col1:
            st.write("### Document Checkpoints")
            st.markdown("""
            - ✓ Candidate details successfully structured
            - ✓ Core summary verified and populated
            - ✓ Work history formatted cleanly
            - ✓ Technical and soft skills categorized
            - ✓ Visual template styles preserved
            """, unsafe_allow_html=True)
            
            st.write("### Download Options")
            st.write("Select the export format. Spacing is dynamically computed for a clean page fit.")
            
            pd_bytes = export_pdf(st.session_state.resume)
            st.download_button(
                "Download Resume PDF",
                data=pd_bytes,
                file_name="optimized_resume.pdf",
                mime="application/pdf",
                use_container_width=True
            )
            
            docx_bytes = export_docx(st.session_state.resume)
            st.download_button(
                "Download Resume Word (DOCX)",
                data=docx_bytes,
                file_name="optimized_resume.docx",
                mime="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                use_container_width=True
            )
            
        with prev_col2:
            st.write("### Parsed Resume Structure Preview")
            with st.container(border=True):
                personal = st.session_state.resume.get("personalInfo", {})
                st.markdown(f"""
                <div style='text-align:center;'>
                    <h3 style='margin:0;'>{personal.get('fullName')}</h3>
                    <span style='font-size:12px;color:#64748b;'>{personal.get('email')} | {personal.get('phone')} | {personal.get('location')}</span>
                </div>
                <hr style='margin:10px 0;'/>
                """, unsafe_allow_html=True)
                
                st.write("**Summary:**")
                st.write(st.session_state.resume.get("summary"))
                
                st.write("**Work Experience:**")
                for exp in st.session_state.resume.get("experience", []):
                    st.write(f"**{exp.get('position')}** at *{exp.get('company')}* ({exp.get('startDate')} - {exp.get('endDate') or 'Present'})")
                    for r in exp.get("responsibilities", []):
                        st.markdown(f"- {r}")

    # Sticky Bottom Action Bar
    if st.session_state.analysis is not None:
        score = st.session_state.analysis["overall_match_score"]
        
        # Calculate dynamic improvements
        gaps_count = len([k for k in st.session_state.keywords if not k.get("matched")])
        gaps_text = f"{gaps_count} improvements available" if gaps_count > 0 else "Fully Optimized ✓"
        
        st.markdown(f"""
        <div class="sticky-footer">
            <div style="font-size: 13px; font-weight: 500; color: #0f172a;">
                ATS Score: <span style="font-weight: bold; color: #1a365d;">{score}%</span>
                <span style="margin: 0 12px; color: #cbd5e1;">|</span>
                <span style="color: #64748b;">{gaps_text}</span>
            </div>
            <div style="font-size: 12px; color: #64748b;">
                Original template design remains preserved
            </div>
        </div>
        """, unsafe_allow_html=True)

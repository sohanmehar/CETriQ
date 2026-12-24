import fitz
import json
import re
import os
from pathlib import Path
from tqdm import tqdm

PIPELINE_DIR = Path(__file__).resolve().parent.parent
PDF_PATH = str(PIPELINE_DIR / "data" / "cap4_2025.pdf")
OUTPUT_FILE = str(PIPELINE_DIR / "output" / "raw_pdf_extracted.json")

# Highly refined corporate DTE identification anchors
COLLEGE_REGEX = re.compile(r"^(\d{4,5})\s*-\s*(.*)")
# 🔥 RE-ENGINEERED BRANCH REGEX: Trailing 'U' status flag wrapper explicitly handled!
BRANCH_REGEX = re.compile(r"^(\d{9,10})([A-Z])?\s*-\s*(.*)")
CATEGORY_PATTERN = re.compile(r"^[A-Z0-9\-\(\)]+$")
CHOICE_CODE_PATTERN = re.compile(r"^\d{9,10}[A-Z]?$")

def clean_noise(line):
    l = line.strip()
    if len(l) < 2 or "State Common Entrance" in l or "Cut Off List" in l or "Legends:" in l:
        return True
    return False

def extract_pdf_to_flat_format():
    print(f"📄 Executing Deep Matrix Spatial Grid Parser: {PDF_PATH}")
    if not os.path.exists(PDF_PATH):
        print(f"❌ Error: Target file node path {PDF_PATH} missing.")
        return

    doc = fitz.open(PDF_PATH)
    flat_records = []
    
    current_college_code = None
    current_branch_code = None
    current_branch_name = None
    
    active_categories = []
    accumulated_ranks = []
    accumulated_percentiles = []

    def flush_and_map_branch_data():
        nonlocal active_categories, accumulated_ranks, accumulated_percentiles
        if current_college_code and current_branch_code and active_categories:
            loop_range = min(len(active_categories), len(accumulated_ranks), len(accumulated_percentiles))
            
            for idx in range(loop_range):
                cat_token = active_categories[idx]
                if CHOICE_CODE_PATTERN.match(cat_token) or len(cat_token) >= 9:
                    continue

                flat_records.append({
                    "collegeCode": current_college_code,
                    "branchCode": current_branch_code,
                    "branchName": current_branch_name,
                    "year": 2025,
                    "round": 4,  # Adjust as needed
                    "category": cat_token,
                    "rank": int(accumulated_ranks[idx]),
                    "percentile": accumulated_percentiles[idx]
                })
        
        active_categories = []
        accumulated_ranks = []
        accumulated_percentiles = []

    for page_num in tqdm(range(len(doc)), desc="Parsing Pages"):
        page = doc.load_page(page_num)
        
        # 📑 Use spatial block streams to bypass structural truncation drops completely
        text_layout = page.get_text("text")
        lines = [line.strip() for line in text_layout.split('\n') if line.strip()]
        
        for line_text in lines:
            if clean_noise(line_text):
                continue
                
            coll_match = COLLEGE_REGEX.match(line_text)
            if coll_match:
                flush_and_map_branch_data()
                current_college_code = coll_match.group(1).zfill(5)
                current_branch_code = None
                current_branch_name = None
                continue
                
            branch_match = BRANCH_REGEX.match(line_text)
            if branch_match:
                flush_and_map_branch_data()
                current_branch_code = branch_match.group(1)
                current_branch_name = branch_match.group(3).strip()
                continue
                
            # 🔥 INLINE STRUCTURAL FALLBACK: Catch codes if layout shifted it during lines wrap
            if not current_branch_code:
                code_search = re.search(r"(\d{9,10})([A-Z])?", line_text)
                if code_search and len(line_text) > 15 and "-" in line_text:
                    flush_and_map_branch_data()
                    current_branch_code = code_search.group(1)
                    current_branch_name = line_text.split('-')[-1].strip()
                    continue

            if "Seats Allotted" in line_text or "State Level" in line_text or line_text.startswith("Stage"):
                continue

            tokens = line_text.split()
            if not tokens:
                continue

            # Process Category Header Row Tokens
            cat_matches = [t for t in tokens if CATEGORY_PATTERN.match(t) and not re.match(r"^\d+\.\d+$", t) and not t.isdigit() and not CHOICE_CODE_PATTERN.match(t)]
            if len(cat_matches) > 0 and len(cat_matches) >= len(tokens) - 2:
                active_categories.extend(cat_matches)
                continue

            # Process Rank Tokens
            if len(tokens) >= 1 and tokens[0].isdigit() and not ("(" in line_text or "." in line_text):
                valid_ranks = [t for t in tokens if t.isdigit() and len(t) < 7]
                accumulated_ranks.extend(valid_ranks)
                continue
            elif len(tokens) >= 2 and tokens[0] in ["I", "II"] and tokens[1].isdigit():
                valid_ranks = [t for t in tokens if t.isdigit() and t not in ["I", "II"] and len(t) < 7]
                accumulated_ranks.extend(valid_ranks)
                continue

            # Process Percentiles Float Token arrays
            if "(" in line_text and "." in line_text:
                for t in tokens:
                    cleaned_t = t.replace("(", "").replace(")", "")
                    if re.match(r"^\d+\.\d+$", cleaned_t):
                        accumulated_percentiles.append(float(cleaned_t))
                continue

    flush_and_map_branch_data()

    os.makedirs(os.path.dirname(OUTPUT_FILE), exist_ok=True)
    with open(OUTPUT_FILE, "w", encoding="utf-8") as f:
        json.dump(flat_records, f, indent=2, ensure_ascii=False)
        
    print(f"\n🚀 System Reparsed Clean! Mapped out {len(flat_records)} full-scale dynamic records to target storage node: {OUTPUT_FILE}")

if __name__ == "__main__":
    extract_pdf_to_flat_format()
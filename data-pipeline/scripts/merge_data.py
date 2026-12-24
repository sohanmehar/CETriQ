import json
import os
from pathlib import Path

PIPELINE_DIR = Path(__file__).resolve().parent.parent

def normalize_pipeline_data(input_staging, branch_out, cutoff_out):
    print("🧠 Normalizing structure tables to dynamic collections...")
    if not os.path.exists(input_staging):
        print("❌ Staging file missing! Please run extract_pdf.py first.")
        return

    with open(input_staging, 'r', encoding='utf-8') as f:
        raw_data = json.load(f)
        
    unique_branches = {}
    cutoffs_list = []
    
    for item in raw_data:
        c_code = item['collegeCode']
        b_code = item['branchCode']
        b_key = f"{c_code}_{b_code}"
        
        # Unique Entity assignment for branch
        if b_key not in unique_branches:
            unique_branches[b_key] = {
                "collegeCode": c_code,
                "branchCode": b_code,
                "branchName": item['branchName']
            }
            
        # Cutoffs Relational rows
        cutoffs_list.append({
            "collegeCode": c_code,
            "branchCode": b_code,
            "year": int(item['year']),
            "round": int(item['round']),
            "category": item['category'],
            "rank": int(item['rank']),
            "percentile": float(item['percentile'])
        })
        
    with open(branch_out, 'w', encoding='utf-8') as f:
        json.dump(list(unique_branches.values()), f, indent=2, ensure_ascii=False)
        
    with open(cutoff_out, 'w', encoding='utf-8') as f:
        json.dump(cutoffs_list, f, indent=2, ensure_ascii=False)
        
    print(f"✅ Complete! Output saved.\n-> Branches: {len(unique_branches)}\n-> Cutoffs: {len(cutoffs_list)}")

if __name__ == "__main__":
    normalize_pipeline_data(
        str(PIPELINE_DIR / "output" / "raw_pdf_extracted.json"),
        str(PIPELINE_DIR / "output" / "branches.json"),
        str(PIPELINE_DIR / "output" / "cutoffs.json"),
    )
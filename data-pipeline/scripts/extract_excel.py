import pandas as pd
import json
import os
from pathlib import Path

PIPELINE_DIR = Path(__file__).resolve().parent.parent

def calculate_tier_label(tier_str):
    # Aapke Excel ke 'Final Tier' (A+, A, B, C, D, F) ke mutabik labels
    mapping = {
        "A+": "Elite",
        "A": "Premier",
        "B": "Strong",
        "C": "Good",
        "D": "Developing",
        "F": "Emerging"
    }
    return mapping.get(str(tier_str).strip().upper(), "Unknown")

def parse_autonomous_status(status_str, college_type_str):
    # Agar kisi bhi column mein 'Autonomous' word hai, toh 'Autonomous' return karein
    combined = (str(status_str) + " " + str(college_type_str)).lower()
    if "autonomous" in combined:
        return "Autonomous"
    return "Non-Autonomous"

def extract_colleges(excel_path, output_path):
    print(f"📊 Parsing Excel Sheets Data: {excel_path}")
    if not os.path.exists(excel_path):
        print(f"❌ Error: {excel_path} not found!")
        return

    # Read sheet without formatting issues
    df = pd.read_excel(excel_path)
    
    colleges = []
    for _, row in df.iterrows():
        # 1. Format College Code cleanly (e.g., 1002 -> "01002")
        raw_code = str(row['Institute Code']).split('.')[0].strip()
        college_code = raw_code.zfill(5)
        
        # 2. Extract Tier details
        final_tier = str(row['Final Tier']).strip().upper() if pd.notna(row['Final Tier']) else "Unknown"
        tier_score = float(row['Tier Score']) if pd.notna(row['Tier Score']) else 0.0
        
        # 3. Clean and map complex fields safely
        city_val = str(row['City']).strip() if pd.notna(row['City']) else "Unknown"
        district_val = str(row['District']).strip() if pd.notna(row['District']) else city_val
        region_val = str(row['Region']).strip() if pd.notna(row['Region']) else "Unknown"
        
        # 4. Standardize College Type
        raw_type = str(row['College Type']).strip() if pd.notna(row['College Type']) else "Private"
        clean_type = "Government" if "government" in raw_type.lower() else "Private"
        
        # 5. Extract Autonomous Status dynamically
        status_val = parse_autonomous_status(row.get('Status', ''), row.get('College Type', ''))

        college_obj = {
            "collegeCode": college_code,
            "collegeName": str(row['Institute Name']).strip(),
            "city": city_val,
            "district": district_val,
            "region": region_val,
            "tier": final_tier,  # 'A+', 'A', 'B', 'C' stores perfectly now
            "tierScore": tier_score,
            "tierLabel": calculate_tier_label(final_tier),
            "collegeType": clean_type,
            "status": status_val,
            "totalIntake": int(row['Total Intake']) if pd.notna(row['Total Intake']) else 0,
            "locationScore": 70,  # Default standard rating baseline
            "recommendationScore": tier_score
        }
        colleges.append(college_obj)
        
    os.makedirs(os.path.dirname(output_path), exist_ok=True)
    with open(output_path, 'w', encoding='utf-8') as f:
        json.dump(colleges, f, indent=2, ensure_ascii=False)
        
    print(f"✅ Extracted {len(colleges)} records perfectly into: {output_path}")

if __name__ == "__main__":
    extract_colleges(
        str(PIPELINE_DIR / "data" / "colleges.xlsx"),
        str(PIPELINE_DIR / "output" / "colleges.json"),
    )
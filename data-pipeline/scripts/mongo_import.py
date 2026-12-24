import json
import os
from pathlib import Path
from pymongo import MongoClient, ASCENDING, DESCENDING, UpdateOne
from dotenv import load_dotenv

PIPELINE_DIR = Path(__file__).resolve().parent.parent
ROOT_DIR = PIPELINE_DIR.parent

# Load .env from pipeline dir, root dir, cet-backend dir, or fallback to cwd
for env_candidate in (PIPELINE_DIR / ".env", ROOT_DIR / ".env", ROOT_DIR / "cet-backend" / ".env"):
    if env_candidate.exists():
        load_dotenv(env_candidate)
        break
else:
    load_dotenv()

def seed_database():
    mongo_uri = os.getenv("MONGO_URI")
    if not mongo_uri:
        print("❌ Error: MONGO_URI missing in .env file!")
        return

    print("🔌 Connecting to MongoDB Atlas Cloud Cluster...")
    client = MongoClient(mongo_uri)
    db = client.get_default_database()
    print(f"🗄️ Target Database: '{db.name}'")
    
    # --- STEP 1: INITIALIZE INDEXES FIRST (Safety Net) ---
    print("🏗️ Ensuring Production Query Indexes Exist...")
    db.colleges.create_index([("collegeCode", ASCENDING)], unique=True)
    db.branches.create_index([("collegeCode", ASCENDING), ("branchCode", ASCENDING)], unique=True)
    
    # Cutoffs compound index (No uniqueness here because multiple rounds/categories will exist)
    db.cutoffs.create_index([
        ("category", ASCENDING),
        ("percentile", DESCENDING),
        ("round", ASCENDING)
    ])

    # --- STEP 2: SMART BULK UPSERT PROCESS ---
    collections_config = {
        str(PIPELINE_DIR / "output" / "colleges.json"): "colleges",
        str(PIPELINE_DIR / "output" / "branches.json"): "branches",
        str(PIPELINE_DIR / "output" / "cutoffs.json"): "cutoffs"
    }
    
    for file_path, coll_name in collections_config.items():
        if not os.path.exists(file_path):
            print(f"⚠️ File skip: {file_path} not found.")
            continue
            
        coll = db[coll_name]
        print(f"\n🔄 Syncing local data with cloud collection '{coll_name}'...")
        
        # 🚨 NO MORE coll.drop() !! We protect existing cloud data now.
        
        with open(file_path, 'r', encoding='utf-8') as f:
            payload = json.load(f)
            if not payload:
                continue
                
            total_records = len(payload)
            batch_size = 5000
            
            # Case A: Cutoffs - Batch check for duplicates before adding
            if coll_name == "cutoffs":
                print(f"📦 Processing {total_records} cutoffs records via Smart Upsert Bulk Ops...")
                
                for i in range(0, total_records, batch_size):
                    chunk = payload[i:i + batch_size]
                    bulk_operations = []
                    
                    for row in chunk:
                        # Composite primary key filter setup for uniqueness matching
                        filter_query = {
                            "collegeCode": row["collegeCode"],
                            "branchCode": row["branchCode"],
                            "year": row["year"],
                            "round": row["round"],
                            "category": row["category"]
                        }
                        # If matches -> update details, if not -> insert raw doc
                        bulk_operations.append(UpdateOne(filter_query, {"$set": row}, upsert=True))
                    
                    if bulk_operations:
                        coll.bulk_write(bulk_operations, ordered=False)
                    print(f"   🔹 Synced records {i} to {min(i + batch_size, total_records)}...")
                    
            # Case B: Colleges (Unique by collegeCode)
            elif coll_name == "colleges":
                bulk_operations = [UpdateOne({"collegeCode": r["collegeCode"]}, {"$set": r}, upsert=True) for r in payload]
                coll.bulk_write(bulk_operations)
                
            # Case C: Branches (Unique by collegeCode + branchCode)
            elif coll_name == "branches":
                bulk_operations = [UpdateOne({"collegeCode": r["collegeCode"], "branchCode": r["branchCode"]}, {"$set": r}, upsert=True) for r in payload]
                coll.bulk_write(bulk_operations)
                
        print(f"🚀 Successfully Synced all documents inside '{coll_name}'")
    
    print("\n🎯 Database is now perfectly up to date with zero data loss!")

if __name__ == "__main__":
    seed_database()
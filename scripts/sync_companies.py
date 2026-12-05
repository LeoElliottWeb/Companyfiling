import os
import re
import time
import zipfile
import requests
import pandas as pd
from bs4 import BeautifulSoup
from supabase import create_client, Client

INDEX_URL = "http://download.companieshouse.gov.uk/en_output.html"
BASE_URL = "http://download.companieshouse.gov.uk/"
ZIP_PATH = "/tmp/companies_house.zip"
EXTRACT_DIR = "/tmp/companies_house_csv"

SUPABASE_URL = os.environ["SUPABASE_URL"]
SUPABASE_SERVICE_KEY = os.environ["SUPABASE_SERVICE_KEY"]
TABLE_NAME = os.environ.get("SUPABASE_TABLE", "companies")

supabase: Client = create_client(SUPABASE_URL, SUPABASE_SERVICE_KEY)

COLUMN_MAP = {
    "CompanyName": "company_name",
    "CompanyNumber": "company_number",
    "ConfStmtNextDueDate": "next_confirmation_statement",
}


def get_latest_zip_url() -> str:
    resp = requests.get(INDEX_URL, timeout=30)
    resp.raise_for_status()
    soup = BeautifulSoup(resp.text, "html.parser")
    for link in soup.find_all("a", href=True):
        href = link["href"]
        if re.search(r"BasicCompanyDataAsOneFile-\d{4}-\d{2}-\d{2}\.zip$", href):
            return href if href.startswith("http") else BASE_URL + href.lstrip("/")
    raise RuntimeError("Could not find BasicCompanyDataAsOneFile zip link on index page.")


def download_and_extract(zip_url: str) -> str:
    print(f"Downloading {zip_url}...")
    with requests.get(zip_url, stream=True, timeout=60) as r:
        r.raise_for_status()
        with open(ZIP_PATH, "wb") as f:
            for chunk in r.iter_content(chunk_size=1024 * 1024):
                f.write(chunk)

    print("Extracting CSV...")
    os.makedirs(EXTRACT_DIR, exist_ok=True)
    with zipfile.ZipFile(ZIP_PATH, "r") as zf:
        csv_names = [n for n in zf.namelist() if n.endswith(".csv")]
        if not csv_names:
            raise RuntimeError("No CSV found inside ZIP archive.")
        zf.extract(csv_names[0], EXTRACT_DIR)
        return os.path.join(EXTRACT_DIR, csv_names[0])


def clean_date(series: pd.Series) -> pd.Series:
    cleaned = series.astype(str).str.strip()
    parsed = pd.to_datetime(cleaned, format="%d/%m/%Y", errors="coerce")
    return parsed.dt.strftime("%Y-%m-%d").where(parsed.notna(), None)


def upsert_with_retry(records: list[dict], max_retries: int = 5):
    for attempt in range(1, max_retries + 1):
        try:
            supabase.table(TABLE_NAME).upsert(
                records, on_conflict="company_number"
            ).execute()
            return
        except Exception as e:
            if attempt == max_retries:
                raise
            wait = attempt * 3
            print(f"Batch warning (attempt {attempt}/{max_retries}): {e}. Retrying in {wait}s...")
            time.sleep(wait)


def process_and_upload(csv_path: str):
    chunk_size = 1000  # Smaller 1,000-row batches prevent Supabase Nano statement timeouts
    total_upserted = 0

    reader = pd.read_csv(
        csv_path,
        dtype=str,
        chunksize=chunk_size,
        on_bad_lines="skip",
        low_memory=False,
    )

    for idx, chunk in enumerate(reader):
        chunk.columns = [c.strip() for c in chunk.columns]

        if "CompanyStatus" in chunk.columns:
            chunk = chunk[chunk["CompanyStatus"] == "Active"]

        valid_cols = {k.strip(): v for k, v in COLUMN_MAP.items() if k.strip() in chunk.columns}
        df = chunk[list(valid_cols.keys())].rename(columns=valid_cols).copy()

        df = df.dropna(subset=["company_number"]).drop_duplicates(subset=["company_number"])

        if "next_confirmation_statement" in df.columns:
            df["next_confirmation_statement"] = clean_date(df["next_confirmation_statement"])

        records = df.where(pd.notna(df), None).to_dict(orient="records")

        if records:
            upsert_with_retry(records)
            total_upserted += len(records)

        if (idx + 1) % 100 == 0:
            print(f"Processed {(idx + 1) * chunk_size:,} raw rows | Upserted {total_upserted:,} records...")

    print(f"Sync complete. Total upserted: {total_upserted:,}")


if __name__ == "__main__":
    url = get_latest_zip_url()
    csv_file = download_and_extract(url)
    process_and_upload(csv_file)

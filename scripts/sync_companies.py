import os
import re
import zipfile
import requests
import pandas as pd
from bs4 import BeautifulSoup
from supabase import create_client, Client

INDEX_URL = "http://download.companieshouse.gov.uk/en_output.html"
BASE_URL = "http://download.companieshouse.gov.uk/"
ZIP_PATH = "/tmp/companies_house.zip"
EXTRACT_DIR = "/tmp/companies_house_csv"

# Supabase credentials injected via GitHub Secrets
SUPABASE_URL = os.environ["SUPABASE_URL"]
SUPABASE_SERVICE_KEY = os.environ["SUPABASE_SERVICE_KEY"]
TABLE_NAME = os.environ.get("SUPABASE_TABLE", "companies")

supabase: Client = create_client(SUPABASE_URL, SUPABASE_SERVICE_KEY)

# Map exact Companies House CSV headers -> your Supabase column names.
# Remove any keys you do not want imported into Supabase.
COLUMN_MAP = {
    "CompanyName": "company_name",
    " CompanyNumber": "company_number",  # Note: CH header often has a leading space
    "CompanyNumber": "company_number",
    "RegAddress.PostCode": "postcode",
    "CompanyCategory": "company_category",
    "CompanyStatus": "company_status",
    "IncorporationDate": "incorporation_date",
    "Accounts.NextDueDate": "accounts_next_due",
    "Returns.NextDueDate": "confirmation_statement_due",
    "SICCode.SicText_1": "sic_code_1",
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
    # Converts UK dd/mm/yyyy to ISO yyyy-mm-dd for Postgres DATE columns
    parsed = pd.to_datetime(series, format="%d/%m/%Y", errors="coerce")
    return parsed.dt.strftime("%Y-%m-%d").where(parsed.notna(), None)


def process_and_upload(csv_path: str):
    chunk_size = 5000  # Upsert 5,000 rows per Supabase request
    total_upserted = 0

    # on_bad_lines='skip' protects against rare malformed 56-column rows in CH exports
    reader = pd.read_csv(
        csv_path,
        dtype=str,
        chunksize=chunk_size,
        on_bad_lines="skip",
        low_memory=False,
    )

    for idx, chunk in enumerate(reader):
        # Strip accidental leading/trailing whitespace from CSV headers
        chunk.columns = [c.strip() for c in chunk.columns]

        # OPTIONAL FILTER: e.g., keep only Active companies
        if "CompanyStatus" in chunk.columns:
            chunk = chunk[chunk["CompanyStatus"] == "Active"]

        # Select & rename mapped columns that exist in the CSV
        valid_cols = {k.strip(): v for k, v in COLUMN_MAP.items() if k.strip() in chunk.columns}
        df = chunk[list(valid_cols.keys())].rename(columns=valid_cols).copy()

        # Drop rows missing a company_number and deduplicate within batch
        df = df.dropna(subset=["company_number"]).drop_duplicates(subset=["company_number"])

        # Format date columns for Postgres
        for date_col in ["incorporation_date", "accounts_next_due", "confirmation_statement_due"]:
            if date_col in df.columns:
                df[date_col] = clean_date(df[date_col])

        # Replace pandas NaN with None (JSON null)
        records = df.where(pd.notna(df), None).to_dict(orient="records")

        if records:
            supabase.table(TABLE_NAME).upsert(
                records, on_conflict="company_number"
            ).execute()
            total_upserted += len(records)

        if (idx + 1) % 20 == 0:
            print(f"Processed {(idx + 1) * chunk_size:,} raw rows | Upserted {total_upserted:,} records...")

    print(f"Sync complete. Total upserted: {total_upserted:,}")


if __name__ == "__main__":
    url = get_latest_zip_url()
    csv_file = download_and_extract(url)
    process_and_upload(csv_file)

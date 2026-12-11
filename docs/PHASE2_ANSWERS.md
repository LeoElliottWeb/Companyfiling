# Phase 2 answers, derived from the running service (11 December 2026)

The brief's §5 questions Q1–Q4 were answered by probing the deployed Edge Function
`file-confirmation-statement`, not by asking the owner. Each answer below is reproducible
with the command shown.

## What was probed

```bash
ANON=$(grep VITE_SUPABASE_ANON_KEY .env | cut -d= -f2)
URL=https://xptlootjhzsunvsqqkro.supabase.co/functions/v1/file-confirmation-statement

curl -s -X POST "$URL" -H "Authorization: Bearer $ANON" \
  -H 'Content-Type: application/json' -d '{}'
# -> {"error":"company_number and statement_date are required."}

curl -s -X POST "$URL" -H "Authorization: Bearer $ANON" \
  -H 'Content-Type: application/json' \
  -d '{"company_number":"00000000","statement_date":"2026-01-01"}'
# -> HTTP 500, {"error":"Companies House XML Gateway rejected filing: <GovTalkMessage …>"}
```

The rejection envelope contains:

```
<Class>ConfirmationStatement</Class>
<Qualifier>error</Qualifier>
<GatewayTest>1</GatewayTest>
<SenderID>00072653000</SenderID>
<Authentication><Method>CHMD5</Method>…</Authentication>
<Number>502</Number><Type>fatal</Type><Text>Authorisation Failure</Text>
<RaisedBy>ConfirmationStatement</RaisedBy>
```

## Q1 — Does it file live, test, or manually?

**Test mode, and the gateway login currently fails.**

- The function builds a real GovTalk `ConfirmationStatement` envelope and posts it to the
  Companies House XML gateway, so the transport works.
- `<GatewayTest>1</GatewayTest>` marks every submission as a gateway **test**: Companies
  House will not treat it as a filing.
- Every probe comes back **502 Authorisation Failure** for presenter `00072653000`, so
  even test submissions are rejected today: the presenter ID and CHMD5 credentials are
  wrong.

Consequence: the product may not say "we submit your statement" yet. `capabilities.filingEnabled`
stays `false` until the presenter credentials work and the function is updated (below).

## Q2 — Can it accept the authentication code, personal codes, registered email, lawful purpose, and choose Standard vs Transitional?

**No.** Unknown fields are ignored:

| Payload sent | Result |
| --- | --- |
| `authentication_code:"X"`, `registered_email_address:"nope"`, `lawful_purpose_statement:true`, `directors:[{personal_code:"bad"}]` | same 502 `Authorisation Failure` — no validation error |
| `directors:[{date_of_birth:"not-a-date"}]` | same 502 — no validation error |
| `{}` | 400 "company_number and statement_date are required." |

Only `company_number` and `statement_date` are required or checked. So the function
currently submits a CS01 **without** the authentication code and without any personal
codes. Since 18 November 2025 Companies House rejects a CS01 whose directors have not
supplied personal codes, and the XML gateway cannot authorise a filing without the
company authentication code. The function has to be rewritten before any real filing can
succeed. `docs/BACKEND_CHANGES.md` §7 lists exactly what it must do.

## Q3 — Does the backend need each director's date of birth?

**No.** An invalid `date_of_birth` is accepted without complaint, so the function does
not read it. `capabilities.requiresDirectorDob` stays `false`, and the UI does not ask.

## Q4 — Are changes (SIC, shareholders, capital, PSC) supported in the same filing?

**No.** The envelope class is `ConfirmationStatement` only; there is no code path for
`SH01`, SIC updates or PSC changes, and the old UI had no step for them.
`capabilities.changesSupported` stays `false`.

## What this means for Phase 2

Per the brief, Phase 2 stops before wiring the filing call:

1. The flow (task list, checks, declarations, payment) is built and validated.
2. `POST /api/portal?action=file` runs every check, then returns **503
   `filing_not_enabled`** instead of calling a function that would reject or silently
   drop the identity-verification fields.
3. `?action=checkout` refuses while `BUSINESS.capabilities.filingEnabled` is false, so
   nobody is charged for a filing this service cannot submit.
4. When the owner has (a) fixed the gateway credentials, (b) updated
   `file-confirmation-statement` per `docs/BACKEND_CHANGES.md` §7, and (c) confirmed a
   test-mode filing is accepted, they set `filingEnabled: true` — one flag, one deploy.

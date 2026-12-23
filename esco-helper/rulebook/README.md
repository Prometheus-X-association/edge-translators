# DS4S-CAT-09 evidence demo (esco_helper)

[`evidence.html`](evidence.html) is a single-page demo for **DS4Skills Rulebook v0.4, rule DS4S-CAT-09** (open standards and shared vocabulary). It sends each entry of a skills dataset to the esco_helper HTTP API. It then exports a JSON evidence report that separates valid ESCO entries, with their official labels, from flagged invalid ones.

- **Reference standard:** ESCO v1.2.1. esco_helper only loads this version, so requests carry no version parameter, and the report declares it.
- **Scope:** esco_helper only. The demo needs no change to esco_helper and no other Edge Translators component.

## Run it

1. Start esco_helper from the `esco-helper` folder:

   ```bash
   docker compose up --build -d
   ```

   On first start it downloads the ESCO tables. It is ready when http://localhost:8080/api/v1/swagger/ opens. To run it without Docker, use this command instead:

   ```bash
   PORT=8080 IP=127.0.0.1 ESCO_FILES_LOCATION=https://storage.googleapis.com/esco-tables-headai ESCO_FILES_PREFIX=esco_labels_expanded npm start
   ```

2. Open `rulebook/evidence.html` in a browser. You can open the file directly; no web server is needed. Step 1 of the page should show **Connected**. If esco_helper runs somewhere else, change the URL field, or open the page with `evidence.html?api=http://host:port/api/v1`.

3. Pick **skills.pass.json**, click **Run validation with esco_helper**, and check that the result is **PASS**. Click **Download report** to save `report.skills.pass.json`.

4. Pick **skills.fail.json** and run the validation again. The result is **FAIL**. Download the report as `report.skills.fail.json`.

**Download dataset** saves the input dataset as a file. You can also edit the JSON on the page, or load your own file with **Open file…**.

## Datasets

The two synthetic datasets are built into the page. Every UUID in them was checked against the running esco_helper. (The UUIDs in the Demo Guide's example resolve to other skills, so they are not reused.)

| Dataset | Content | Expected |
|---|---|---|
| `skills.pass.json` | Four valid ESCO IDs (`esco:<uuid>` and full-URI forms), plus one label-only French ESCO term (`travailler en équipe`) | PASS, 5 of 5 valid |
| `skills.fail.json` | Two valid ESCO IDs, one malformed ID (`esco:invalid-9999-xyz`), one well-formed UUID that is not in ESCO, and one proprietary label | FAIL, 2 valid and 3 invalid |

Input format: `{ "targetLanguage": "en", "items": [ { "id": "...", "label": "...", "language": "fr" } ] }`

- `targetLanguage` is the language of the official labels in the report: `en`, `fr`, `fi`, `es` or `de`.
- `id` can be `esco:<uuid>`, a bare UUID or a full `http://data.europa.eu/esco/<type>/<uuid>` URI.
- `language` is optional and gives the language of a label-only entry. It defaults to `targetLanguage`.

## How each entry is checked

| Entry | esco_helper call | Valid when | Otherwise flagged with |
|---|---|---|---|
| Has an `id` | `POST /esco/getLabel` | The UUID exists in ESCO, and the call returns its official label | `Identifier not found in ESCO v1.2.1`, or `Malformed identifier (not an ESCO UUID); …` |
| Has only a `label` | `POST /esco/translate`, exact match (`maxDistance: 0`, no synonyms) | The label is an official ESCO term | `No ESCO identifier, and the label is not an official ESCO v1.2.1 term` |

The status is **PASS** when no entry is invalid, and **FAIL** otherwise. If esco_helper is unreachable, or rejects the language, the run stops and no report is produced. The **esco_helper calls** section of the page lists every request sent and every response received.

## Evidence report

```json
{
  "buildingBlock": "Edge Translators (esco_helper)",
  "ruleId": "DS4S-CAT-09",
  "rulebook": "DS4Skills Rulebook v0.4",
  "referenceStandard": "ESCO v1.2.1",
  "dataset": "skills.fail.json",
  "targetLanguage": "en",
  "escoHelperApi": "http://localhost:8080/api/v1",
  "generatedAt": "2026-12-23T14:26:09.055Z",
  "summary": { "total": 5, "valid": 2, "invalid": 3, "status": "FAIL" },
  "validItems": [
    { "id": "esco:ccd0a1d9-afda-43d9-b901-96344886e14d", "inputLabel": "Python",
      "officialLabel": "Python (computer programming)", "language": "en", "matchedBy": "id" }
  ],
  "flaggedInvalidItems": [
    { "id": "esco:3f0e9c4a-1b2d-4c5e-8f7a-9b0c1d2e3f4a", "inputLabel": "Synergy orchestration",
      "reason": "Identifier not found in ESCO v1.2.1" }
  ]
}
```

The arrays above are shortened: a real report lists every entry.

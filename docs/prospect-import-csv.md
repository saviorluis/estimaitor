# Prospect CSV import

## Status

**JAC Research CSV V1 is implemented** (browser / `localStorage` only). Use **Import CSV** on `/prospects`.

An older, wider column layout for form-parity and `past_project` rows remains documented below as a **future** format. It is **not** what the V1 importer reads. Do not mix the two layouts in one file.

---

## JAC Research CSV V1 (implemented)

**Format id:** `jac-research-csv-v1`  
**Code:** `src/lib/prospects/csvImport.ts`  
**Example template:** downloadable from the Import CSV dialog (`jac-research-csv-v1-example.csv`).

### File rules

- UTF-8, comma-separated, standard CSV quoting (commas, quotes, and newlines inside quoted fields).
- First row is the header. Column names are matched case-insensitively; spaces become underscores.
- Required columns must be present. Unknown columns are reported and, when non-empty, preserved on the imported record under `importMeta.unknownFields`.
- Blank optional cells mean “not known”.
- Dates are `YYYY-MM-DD`. No customer email/phone columns — do not put personal contact details in the file.
- No geocoding, web lookups, StarNet agents, scraping, or external research during import.

### Columns

| Column | Required | Maps to (internal) | Notes |
| --- | --- | --- | --- |
| `name` | **yes** | `ManualProspect.name` | Property / prospect label. |
| `address` | **yes** | `address.line1/city/state/zip` | Single string: `street, city, ST ZIP` (ZIP optional but recommended). |
| `record_id` | no | `importMeta.recordId` | Preserved when valid (≤64 chars). **Not** used as storage `id`. Used for duplicate flags. |
| `property_id` | no | `importMeta.propertyId` | Preserved when valid. **Never invented.** Same `property_id` alone is a warning, not sameness. |
| `latitude` | no (pair) | `coordinates.lat` | Both lat+lng or neither. |
| `longitude` | no (pair) | `coordinates.lng` | |
| `property_type` | no | `propertyType` | `residential` \| `commercial` \| `construction` \| `unclassified`. Blank → `unclassified` (warned; never auto-commercial). Invalid values are rejected. **Not** `project_type`. **Not** cleaning type. |
| `project_type` | no | `researchProjectType` | Research / building-use label (e.g. `office`, `retail`). **Not** `property_type`. **Not** estimator cleaning type. Never changes pricing. |
| `source` | no | `source.type` or `source.note` | If value is a known `ManualSourceType`, used as type; otherwise stored as note with type `other`. |
| `source_url` | no | `source.url` | Full `http://` or `https://` URL. |
| `collected_at` | no | `researchedAt` | Defaults to import date. |
| `confidence` | no | `importMeta.confidenceRaw` | Research confidence only — **not** window-count confidence, **not** cleaning type. |
| `status` | no | `status` | Defaults to `new`. Same enum as the Add Prospect form. |
| `notes` | no | `internalNotes` | |

### Behaviour

- **Preview first**; nothing is saved until Confirm.
- **Rejected rows** (validation errors) are listed and not imported; fix and re-import.
- **Duplicates are flagged, never silently overwritten:** same/similar address (existing form rules) and/or same `record_id`. User may opt in per duplicate row to import as a **new** prospect.
- Imported rows use `dataOrigin: "import"` and `importMeta.format: "jac-research-csv-v1"`.
- Storage ids are always new `mp-…` ids. Valid `record_id` / `property_id` are provenance only.
- Quote handoff, search/filter/sort, map, backup, and pricing paths are unchanged by this importer.

### Example

```csv
name,address,record_id,property_id,latitude,longitude,property_type,project_type,source,source_url,collected_at,confidence,status,notes
Elm Street Lofts,"120 N Elm St, Greensboro, NC 27401",rec-0001,prop-elm-01,36.0726,-79.7920,commercial,office,drive_by,https://example.com/listing,2026-10-03,medium,researching,"Street-facing glass; alley access only"
```

---

## Future / legacy planned layout (not V1)

The following multi-column layout (street/city/state/zip separate, `record_type`, window counts, past projects, etc.) was drafted earlier for form-parity imports. **V1 does not implement it.** Keep spreadsheets in JAC Research CSV V1 for the current importer.

<details>
<summary>Historical column notes (planned, not built)</summary>

Shared columns previously proposed: `record_type`, `external_id`, `property_name`, `street`, `city`, `state`, `zip`, `property_type`, `window_count`, `count_confidence`, `source_type`, `source_url`, `source_note`, `researched_date`, `status`, `internal_notes`, coordinates, stories, square footage, scope notes, preliminary price, reference URLs, follow-up date; plus `past_project`-only columns (`completed_date`, `service_type`, `estimator_project_type`, …).

Field mapping intent vs V1:

| Older planned column | Closest V1 column |
| --- | --- |
| `property_name` | `name` |
| `street`+`city`+`state`+`zip` | `address` |
| `external_id` | `record_id` |
| `source_type` / `source_note` | `source` |
| `researched_date` | `collected_at` |
| `internal_notes` | `notes` |
| `estimator_project_type` / building use | `project_type` → `researchProjectType` |
| `service_type` / cleaning | **out of V1** (do not put cleaning type in `project_type`) |

</details>

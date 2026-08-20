# Opportunity Detail Enrichment Design

## Purpose

Opportunity Atlas indexes a **factual, compact representation** of each public opportunity rather than republishing a source page. After a collector identifies an opportunity detail page, the enrichment pipeline fetches that detail page, extracts the clearly available facts, produces a concise summary, and re-scores the opportunity using those enriched facts. This applies uniformly to scholarships, grants, jobs, seminars, conferences, and calls for papers.

| Concern | Enrichment behavior |
| --- | --- |
| Source detail page | Retained as the provenance link for every indexed record. |
| Summary | A bounded factual summary is generated only from the fetched page text. It must not invent eligibility, awards, deadlines, or requirements. |
| Matching facts | Eligibility, requirements, award or compensation, location, and dates are extracted into structured fields used by suitability and efficiency scoring. |
| Direct destination | The pipeline stores a direct application or registration URL only when the detail page exposes a clear, safe application action. |
| Missing or blocked page | The record remains usable with the verified source-page link and an explicit enrichment status. No access-control measure is bypassed. |

## Detail-page collection policy

The pipeline fetches only public HTML pages using an identifying user agent, a fixed timeout, a strict text-size limit, and a small per-refresh budget. The budget ensures that a scheduled request can complete inside its platform timeout while gradually enriching all eligible records over subsequent source runs. Raw page content is not retained; only a compact factual summary and extracted fields are stored.

The system treats HTTP `401`, `403`, `429`, challenge pages, CAPTCHA pages, and access-denied pages as **access restricted**. It does not attempt browser automation, credential use, rate-limit evasion, or retry loops to circumvent those controls. Any other fetch or parsing failure is recorded as a non-fatal enrichment failure so that source collection and discovery continue.

## Direct application and registration links

An application destination must be an absolute `http` or `https` URL discovered from an explicit action such as **Apply**, **Apply now**, **Application**, **Register**, **Registration**, **Submit application**, or **Start application**. The resolver rejects script URLs, mail links, telephone links, fragments, malformed URLs, and clearly non-action navigation links. It preserves the source detail page if it cannot establish a direct destination with sufficient confidence.

| Destination status | Meaning shown in the product |
| --- | --- |
| `direct` | A clear application or registration destination was found on the detail page. |
| `source_page` | No direct destination was established; users should review the original detail page. |
| `access_restricted` | The source page blocked automated reading; users can still open the verified source page themselves. |
| `failed` | A temporary enrichment failure occurred; the record remains available and may be retried later. |

## Matching and user experience

The matching system uses the enriched summary together with extracted eligibility and requirements. This makes **Suitability** more specific to the actual opportunity and lets **Efficiency** reflect documents or tasks the user may need. The interface identifies whether an item has been detail-enriched and labels the action as **Apply / register** only for a direct destination; otherwise it labels the action as **Open source details**.

## CFPList content boundary

A representative CFPList detail page places opportunity text in a `div.entry` block but also includes global navigation, a Pro subscription upsell, a platform-wide `/Submit` route, and related-listing controls. CFPList enrichment therefore scopes facts and summaries to the `div.entry` block. It never treats CFPList's global `/Submit` route or Pro pages as an application destination. An external organizer URL or a clearly labelled opportunity-specific submission route within the entry can be retained; otherwise the verified source detail page remains the destination.

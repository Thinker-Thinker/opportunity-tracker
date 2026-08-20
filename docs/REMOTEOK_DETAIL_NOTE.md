# RemoteOK Detail-Page Enrichment Note

On 20 August 2026, the `Remote Hotline Paralegal` detail page exposed a complete `JobPosting` JSON-LD record containing the job description, salary range, employment type, and remote-location data. The page's rendered `<main>` also contains global site navigation and related-job listings, so summary extraction must prefer a substantive `JobPosting.description` value over broad page text.

The visible RemoteOK application controls resolve to the source's short application route (`/l/{jobId}`). This route is retained as an application destination because the original page exposes no more-specific external endpoint in its HTML. The enrichment process must not treat global navigation or related-job controls as an application link for the current listing.

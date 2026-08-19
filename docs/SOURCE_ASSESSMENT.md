# Opportunity Source Assessment

## User-requested sites

| Source | Category | Public listing access | Indexing decision | Rationale |
| --- | --- | --- | --- | --- |
| Scholarship Region | Scholarships | Available | Candidate for a respectful HTML adapter | The home and scholarship category pages expose individual article URLs with scholarship titles. Individual opportunity pages should be indexed as the source record, with any outbound official application link extracted separately when available. |
| International Conference Alerts | Conferences | Access denied from the collection environment | Do not crawl until access is explicitly granted | The site returned `{"message":"Please contact the site owner for access."}`. The application will not attempt to bypass this access control. |
| Grants.gov | Grants | Available | Preferred RSS source | Grants.gov publicly publishes new and modified opportunity RSS feeds by agency and category, with official opportunity records. |
| WikiCFP | Conferences and calls for papers | Available | Candidate for a cautious HTML adapter | Public listings expose individual call-for-papers records and state that category/list feeds are available. The source should be labelled as a directory and retain its event detail URL. |
| Scholarship America | Scholarships | Available | Candidate for an HTML adapter | The public browse page exposes direct `Learn More` links to individual Scholarship America opportunity pages. |
| University of Pennsylvania Call for Papers | Calls for papers | Available | Candidate for RSS or HTML adapter | The public directory exposes a recent-posts category and states that it uses RSS feeds. It also warns that it cannot verify listing validity, so its records must carry a directory-quality label and retain the detail page link. |
| CFP List | Calls for papers and conferences | Available | Candidate for an HTML adapter | The public list reports active CFPs, exposes event and abstract deadlines, organization/location snippets, and a `Read more` detail action. |

## Source-specific indexing rules

Scholarship America detail pages are authoritative destination pages and expose program status, award amount, deadline, institutions, state or territory, and short eligibility text. Their direct detail URL will be stored as both the source record and application destination unless a clearer official application action is detected on the detail page.

The Scholarship America browse page exposes stable listing URLs under `/scholarship/<slug>/`. It includes a labelled card-heading link for each record, so the adapter can capture the visible scholarship name rather than generic `View Scholarship` or `Learn more` actions.

Opportunity Desk’s category page includes a mixture of editorial navigation and individual dated opportunity posts. Its adapter must reject `/category/`, `/author/`, policy, and utility paths, then accept dated post paths such as `/2026/08/19/<opportunity-slug>/`.

Scholarship Region publishes a public RSS feed at `https://www.scholarshipregion.com/feed/`. It returned HTTP 200 with `application/rss+xml` during assessment, making it a more reliable and structured collection endpoint than homepage parsing while retaining the original scholarship detail links.

Scholarship Region is a directory source. The initial index will retain its individual scholarship detail page as the source record. A follow-up detail fetch may promote a clearly labelled official `Apply`, `Apply now`, `Application`, `Register`, or `Submit` URL to the application destination; otherwise users continue to the original source detail page.

CFP directories are also directory sources. Their listing detail URL is retained as the source record. The platform will never follow or submit any external application form automatically.

The Grants.gov RSS endpoint could not be parsed as raw XML by the extraction environment during assessment, despite Grants.gov publicly documenting its feed URLs. The existing grant source therefore remains in the catalogue while an API-specific adapter is preferable to relying on this feed response.

International Conference Alerts is a prominent search directory for upcoming conferences, seminars, and workshops. Its homepage does not expose a stable static listing or RSS endpoint to the collector during assessment, so it will be retained as a catalogue source and indexed only when its public list/detail markup can be collected without browser automation. The adapter will not attempt to bypass site controls or automate form interactions.

Additional research did not identify a stable public listing path for International Conference Alerts. The collection remains deliberately passive for that source. Conference Alerts, CFP List, and the University of Pennsylvania call-for-papers directory remain crawl-friendly alternatives for future conference coverage; no substitute is represented as the requested source.

Conference Alerts exposes public country-listing pages such as `https://conferencealerts.com/country-listing?country=India`. The verified India page lists 96 events, groups dates by month, and links to individual `show-event?id=...` detail pages. This is a strong candidate for a dedicated bounded adapter and offers a crawl-friendly complement to International Conference Alerts.

## Additional candidates requiring adapter-level review

| Source | URL | Potential fit |
| --- | --- | --- |
| Scholarship America | https://scholarshipamerica.org/students/browse-scholarships/ | Public scholarship browse page with eligibility and deadline-oriented listings. |
| University of Pennsylvania Call for Papers | https://call-for-papers.sas.upenn.edu/ | Academic calls-for-papers directory that publicly references RSS feeds. |
| CFP List | https://www.cfplist.com/ | Public directory for calls for papers, conferences, fellowships, and publishing opportunities. |
| Opportunity Desk | https://opportunitydesk.org/category/fellowships-and-scholarships/ | Public global-opportunities directory with scholarship, fellowship, conference, training, and study-abroad categories, plus individual opportunity pages. |
| Simpler.Grants.gov | https://simpler.grants.gov/search | Public grant search experience; retain as a manual or future dedicated API/search adapter until its response structure is validated. |

## Collection principles

The collector will only fetch public pages that permit ordinary access, preserve the public listing or detail-page URL, and prefer an official organizer or application URL when a clearly labelled outbound link is present. Access-controlled sources are retained for manual review rather than scraped.

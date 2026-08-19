# Opportunity Tracker MVP Design

## Product Scope

Opportunity Tracker is a multi-user, authenticated workspace for discovering and progressing opportunities. The platform treats scholarships, grants, seminars, conferences, and jobs as one normalized opportunity object, retaining type-specific source information without making the interface type-specific. New users begin with a guided empty state: they create a profile, add a source, or save an opportunity, rather than receiving fabricated content.

## Core Data Model

| Domain | Responsibility |
|---|---|
| Profile | Holds the user-owned structured career profile, CV text, voice notes, and adjustable score weights. |
| Source | Represents a public feed, API, ATS board, or manually submitted URL. Sources may be public or user-managed. |
| Opportunity | Stores the normalized canonical opportunity record, source provenance, dates, requirements, eligibility, and lifecycle state. |
| Match | Stores a user-specific, explainable score for an opportunity. Scores are never shared across users. |
| Application | Tracks a saved opportunity through the exact pipeline `New → Shortlisted → Preparing → Applied → Under Review → Won/Rejected`. |
| Document | Stores only document metadata and an object-storage key. File bytes stay outside the database. |
| Draft | Connects a letter output and its versions to an opportunity or application. |
| Notification | Holds in-app alerts and future digest delivery records. |

## Scoring Contract

Each saved or newly collected opportunity receives a user-specific composite result built from three dimensions labeled exactly **Suitability**, **Urgency**, and **Efficiency**. Suitability compares structured requirements with the structured profile. Urgency is a deterministic deadline-decay measure. Efficiency considers whether the document vault already covers the required materials. Default weights are 50%, 30%, and 20%, respectively, but every user can change them. The persisted result includes matched signals, gaps, and a concise explanation, so a score is useful rather than opaque.

## Collection and Scheduled Processing

Collection is represented as independent source adapters. The initial adapter classes are RSS/Atom, public JSON API, Greenhouse/Lever/Ashby ATS board, and manual URL. Every adapter must return raw source material first; a normalization layer transforms it into the canonical opportunity record; a deduplication layer uses a canonical key and source metadata; the scorer then recalculates matches only for relevant user profiles. A later schedule will invoke a protected HTTP callback rather than an in-process timer, preserving execution reliability on autoscaling hosting.

The MVP includes the data structures, protected callback boundary, source run state, and user-configurable digest preference necessary for automatic processing. Activating the live recurring schedule requires a deployed site, so it is deliberately deferred until the working application has been verified and a release version has been saved.

## Design Language

The interface uses a calm editorial workspace style: warm stone surfaces, near-black ink typography, restrained plum as the primary action color, muted sage for positive progression, and amber only for deadline attention. A high-contrast serif display face adds distinction to section headings while a precise sans-serif supports dense operational screens. Cards have generous internal space, lightly tinted shadows, and a subtle rail motif that gives the feed and Kanban board a recognizable rhythm. Motion is limited to short opacity and transform transitions, with a reduced-motion fallback.

The dashboard is responsive by default. On large screens, it keeps contextual navigation and summary intelligence visible side by side. On smaller screens, the application favors a single readable column and makes actions reachable without horizontal scrolling.

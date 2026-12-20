# Pulse36 — Live 36-Hour Indian Job Aggregator & Custom Engine

Pulse36 is a dark-theme 3D, zero-sign-in job discovery portal focused on verified job openings posted within the last **36 hours** across major Indian cities and Remote (India).

## Key Features
- **Strict 36-Hour Expiry**: Older openings (`>36h`) are automatically purged on the server and client so only fresh postings remain visible.
- **808 Curated Companies Registry**: Covers settled **Product-Based** (`314`), **Service-Based** (`226`), and **Startup** (`268`) companies, including **182** live public ATS feeds (`Greenhouse`, `Lever`, `Ashby`, `SmartRecruiters`, `Workable`).
- **Hourly Multi-Source Crawler**: Automatically polls verified ATS career pages, **LinkedIn India**, **Shine.com**, **Y Combinator**, **RemoteOK**, **WeWorkRemotely**, **Remotive**, **Himalayas**, **Jobicy**, and **Arbeitnow** every 60 minutes.
- **Pulse36 Custom Engine & Batch Importer**:
  - Subscribe to custom public **RSS 2.0 / Atom / JSON / Schema.org `JobPosting`** feeds with SSRF validation.
  - Import **CSV / JSON** exports (compatible with `python-jobspy` exports for **Naukri**, **Glassdoor**, **Indeed**, and **LinkedIn**) with automatic 36h pruning, direct apply URL validation, ScamGuard verification, and deduplication.
  - Configure optional sanctioned partner APIs (**JSearch**, **SerpApi**, **Jooble**, **Careerjet**, **Adzuna**) via environment variables or the in-app **Engines** modal.
- **Citywise Filtering & Resume Matching**: Local-first city filtering across Pune, Delhi NCR, Hyderabad, Bengaluru, Mumbai, Lucknow, Chennai, Kolkata, Ahmedabad, and Remote (India), plus client-side resume parsing (`PDF`, `DOCX`, `TXT`) with zero sign-in required.
- **Direct Apply Links & Structured JD Drawer**: Rejects generic career homepages and search-result links in favor of direct job post URLs, paired with parsed Overview / Responsibilities / Requirements summaries, Save bookmarks, and Share modals.

## Quick Start

```bash
npm install
npm run typecheck
npm run build
npm start
```

For local hot-reload development (API on `:3001` + Vite frontend):

```bash
npm run dev
```

Copy `.env.example` to `.env` if you want to configure optional partner API keys.

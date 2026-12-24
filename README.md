# Advocate Registry — Live Bar Enrolment Number Lookup

React + Vite web app with a Node/Express backend that looks up advocates by bar enrolment number from real public sources and displays profile details with photographs where published.

## Run

```powershell
npm install
npm run dev
```

This starts both servers:
- Web UI: http://localhost:5173
- Lookup API: http://localhost:3001

For production: `npm run build` then `npm start` (serves both UI and API at http://localhost:3001).

## Live data sources

The backend (`server/index.js`) queries these sources in order and normalizes the response:

| Source | Enrolment format | Photo? |
| --- | --- | --- |
| **Bar Council of Kerala** (`barcouncilkerala.org/lawyer-registry-list` → `bck-portal.qourt.net/External/SearchLawyerData`) | `K/003560/2022`, `KL/003560/2022`, `3560/2022` | **Yes** — official profile photo on Azure Blob Storage, plus mobile, email, category, bar association & enrolment date |
| State Bar Council of Madhya Pradesh (`sbcofmp.org.in/frmIntimation.aspx`) | `MP/1/2011` | **Yes** — official photograph |
| Bar Council of Uttar Pradesh (`upbarcouncil.com/AdvocateOnRoll.aspx/1000`) | `UP01698/76` | Only for Bar Council members whose gallery name matches |
| Bar Councils by eCourtsIndia (`barcouncils.ecourtsindia.com/check`) | e.g. `D/118/1988` | No |
| Pro Bono Services, Dept. of Justice (`probono-doj.in`) | Enrichment by state + enrolment | No |

Try: `K/003560/2022`, `K/000050/2022`, `K/001000/2024`, `MP/1/2011`, `UP01698/76`, `D/118/1988`.

## About Court Click

Court Click (`courtclick.com`, by Digilaw Legal Software Pvt Ltd, Ernakulam) is a **private case-tracking app**, not an advocate directory. It works by phone-OTP login → selecting a case state (e.g. Kerala) → adding an advocate enrolment number → fetching that advocate's daily causelist and case listings from court/eCourts feeds. Its enrolment-number lookup returns **court cases, not advocate personal profiles or photos**, and its API is app/authenticated. The official Bar Council of Kerala directory above is the source that publishes advocate details with photographs.

Photographs are served through `/api/photo` (host allow-list) to avoid mixed-content and hotlink blocking. Results are cached in memory for 30 minutes.

## Import your own data

Use **Import CSV / JSON** on the search page to load an advocate dataset with photos. Required column/field: `enrolmentNumber`. Other recognized fields: `fullName`, `fatherName`, `dateOfBirth`, `gender`, `barCouncil`, `state`, `enrolmentDate`, `qualification`, `practiceArea`, `officeAddress`, `district`, `mobile`, `email`, `photoUrl`, `status`. Imported data is stored in the browser's `localStorage` and takes priority over live lookups.

## Important note

No single public database publishes complete profiles + photos for every enrolled advocate in India. Official rolls generally publish name, enrolment number, father's name, address and enrolment date without photos; only some councils (e.g. MP intimation pages) publish photographs. Only the respective State Bar Council can confirm an enrolment.

import { useState } from "react";
import type { Advocate, LookupAttempt } from "../data/advocates";

interface AdvocateDetailsProps {
  advocate: Advocate | null;
  notFound: boolean;
  loading: boolean;
  searchedValue: string;
  attempts?: LookupAttempt[];
  onBack: () => void;
  onViewCases: (advocate: Advocate) => void;
}

export function AdvocateDetails({
  advocate,
  notFound,
  loading,
  searchedValue,
  attempts = [],
  onBack,
  onViewCases,
}: AdvocateDetailsProps) {
  const [failedPhotoUrl, setFailedPhotoUrl] = useState<string | null>(null);
  if (loading) {
    return (
      <section className="details-section">
        <div className="details-card">
          <button type="button" className="back-btn" onClick={onBack}>
            &larr; Back to Search
          </button>
          <div className="empty-state">
            <div className="spinner" />
            <h2>Searching official sources...</h2>
            <p>
              Looking up <strong>{searchedValue}</strong> across Bar Council websites.
              This may take a few seconds.
            </p>
          </div>
        </div>
      </section>
    );
  }

  if (notFound) {
    return (
      <section className="details-section not-found">
        <div className="details-card">
          <button type="button" className="back-btn" onClick={onBack}>
            &larr; Back to Search
          </button>
          <div className="empty-state">
            <div className="empty-icon">&#128695;</div>
            <h2>No record found</h2>
            <p>
              No advocate matched enrolment number <strong>"{searchedValue}"</strong> in the
              sources reachable from this server.
            </p>
            {attempts.length > 0 && (
              <div className="attempts">
                <h3>Lookup results</h3>
                <ul>
                  {attempts.map((a, i) => (
                    <li key={i}>
                      <strong>{a.source}:</strong>{" "}
                      {a.status === "not-found"
                        ? "no match"
                        : a.status === "unavailable"
                        ? `unavailable (${a.reason || "blocked"})`
                        : "matched"}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <div className="official-links">
              <p>Check directly on official portals:</p>
              <div className="link-row">
                <a href="https://barcouncilkerala.org/lawyer-registry-list" target="_blank" rel="noreferrer">
                  Kerala Bar Council Registry &nearr;
                </a>
                <a href={`https://barcouncils.ecourtsindia.com/check?enrolment=${encodeURIComponent(searchedValue)}`} target="_blank" rel="noreferrer">
                  eCourtsIndia Bar Card Check &nearr;
                </a>
                <a href="https://sbcofmp.org.in/enroll.aspx" target="_blank" rel="noreferrer">
                  MP Bar Council &nearr;
                </a>
                <a href="http://upbarcouncil.com/AdvocateOnRoll.aspx/1000" target="_blank" rel="noreferrer">
                  UP Bar Council &nearr;
                </a>
              </div>
            </div>
          </div>
        </div>
      </section>
    );
  }

  if (!advocate) return null;

  const initials = advocate.fullName
    .split(" ")
    .filter(Boolean)
    .map((n) => n[0])
    .join("")
    .toUpperCase()
    .slice(0, 2);

  const groups: { title: string; rows: [string, string | undefined][] }[] = [
    {
      title: "Personal Information",
      rows: [
        ["Father's / Husband's Name", advocate.fatherName],
        ["Date of Birth", advocate.dateOfBirth],
        ["Age", advocate.age ? `${advocate.age} years` : undefined],
        ["Gender", advocate.gender],
        ["Category", advocate.category],
      ],
    },
    {
      title: "Enrolment Information",
      rows: [
        ["Bar Council", advocate.barCouncil],
        ["State", advocate.state],
        ["Enrolment Date", advocate.enrolmentDate],
        ["Certificate Number", advocate.certificateNumber],
        ["Qualification", advocate.qualification],
        ["Status", advocate.status],
      ],
    },
    {
      title: "Practice & Address",
      rows: [
        ["Practice Area", advocate.practiceArea],
        ["Office / Residential Address", advocate.officeAddress],
        ["District", advocate.district],
        ["Bar Association / Place of Practice", advocate.barAssociation],
        ["Chamber / Room", advocate.chamber],
      ],
    },
    {
      title: "Contact",
      rows: [
        ["Mobile", advocate.mobile],
        ["Email", advocate.email],
      ],
    },
  ];

  const showPhoto = Boolean(advocate.photoUrl) && failedPhotoUrl !== advocate.photoUrl;

  return (
    <section className="details-section">
      <div className="details-card">
        <button type="button" className="back-btn" onClick={onBack}>
          &larr; Back to Search
        </button>

        <div className="details-header">
          <div className="photo-wrapper">
            {showPhoto && advocate.photoUrl ? (
              <img
                src={advocate.photoUrl}
                alt={advocate.fullName}
                className="advocate-photo"
                onError={() => setFailedPhotoUrl(advocate.photoUrl || null)}
              />
            ) : null}
            <div className={`photo-initials ${showPhoto ? "" : "visible"}`} aria-hidden="true">
              {initials}
            </div>
          </div>
          <div className="info">
            <div className="name-row">
              <h1>{advocate.fullName}</h1>
              {advocate.status && advocate.status !== "Unknown" && (
                <span className={`status-badge ${advocate.status.toLowerCase()}`}>
                  {advocate.status}
                </span>
              )}
            </div>
            <p className="enrolment-badge">{advocate.enrolmentNumber}</p>
            {advocate.fatherName && <p className="father">{advocate.fatherName}</p>}
            {!showPhoto && (
              <p className="photo-note">Photograph not published by the source for this record.</p>
            )}
            <div className="hc-search-links">
              <h4>Kerala High Court Case Search</h4>
              <p className="link-row">
                <a href="https://hckinfo.keralacourts.in/digicourt/Casedetailssearch/Statusadvname?advocate_name={advocate.fullName}" target="_blank" rel="noreferrer">
                  High Court Info Portal &nearr;
                </a>
                <a href="https://ecourt.keralacourts.in/digicourt/Casedetailssearch?advocate_name={advocate.fullName}" target="_blank" rel="noreferrer">
                  eCourts Kerala &nearr;
                </a>
                <a href="https://services.india.gov.in/service/detail/check-status-of-cases-of-kerala-high-court" target="_blank" rel="noreferrer">
                  India Gov Service &nearr;
                </a>
              </p>
              <button className="btn-view-cases" onClick={() => window.open(`https://hckinfo.keralacourts.in/digicourt/Casedetailssearch/Statusadvname?advocate_name=${encodeURIComponent(advocate.fullName)}`, '_blank')}>
                View Cases
              </button>
            </div>
          </div>
        </div>

        <div className="details-grid">
          {groups
            .filter((g) => g.rows.some(([, value]) => value))
            .map((g) => (
              <div className="detail-group" key={g.title}>
                <h3>{g.title}</h3>
                <dl>
                  {g.rows
                    .filter(([, value]) => value)
                    .map(([label, value]) => (
                      <div className="detail-row" key={label}>
                        <dt>{label}</dt>
                        <dd>
                          {label === "Mobile" && value ? (
                            <a href={`tel:${value}`}>{value}</a>
                          ) : label === "Email" && value ? (
                            <a href={`mailto:${value}`}>{value}</a>
                          ) : (
                            value
                          )}
                        </dd>
                      </div>
                    ))}
                </dl>
              </div>
            ))}
        </div>

        <div className="detail-actions">
          <button
            type="button"
            className="action-btn cases"
            onClick={() => onViewCases(advocate)}
          >
            &#128193; View Cases
          </button>
          {advocate.mobile && (
            <a className="action-btn tel" href={`tel:${advocate.mobile}`}>
              &#128222; Call {advocate.mobile}
            </a>
          )}
          {advocate.email && (
            <a className="action-btn email" href={`mailto:${advocate.email}`}>
              &#9993; Email
            </a>
          )}
        </div>

        {advocate.sources && advocate.sources.length > 0 && (
          <div className="sources">
            <h3>Data Sources</h3>
            <ul>
              {advocate.sources.map((s, i) => (
                <li key={i}>
                  {s.url ? (
                    <a href={s.url} target="_blank" rel="noreferrer">
                      {s.name} &nearr;
                    </a>
                  ) : (
                    <strong>{s.name}</strong>
                  )}
                  {s.note && <span className="source-note-inline"> — {s.note}</span>}
                </li>
              ))}
            </ul>
            <p className="disclaimer">
              Only the respective State Bar Council can confirm an enrolment. Details shown
              are reproduced from published lists and may be incomplete.
            </p>
          </div>
        )}
      </div>
    </section>
  );
}

import { useCallback, useEffect, useMemo, useState } from "react";
import type { Advocate, AdvocateCasesResponse, OfficialCourtLink } from "../data/advocates";

interface AdvocateCasesProps {
  advocate: Advocate;
  onBack: () => void;
}

function formatDisplayDate(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}

export function AdvocateCases({ advocate, onBack }: AdvocateCasesProps) {
  const [data, setData] = useState<AdvocateCasesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [errorLinks, setErrorLinks] = useState<OfficialCourtLink[]>([]);
  const [selectedDate, setSelectedDate] = useState("");
  const [filterQuery, setFilterQuery] = useState("");

  const fetchCases = useCallback(
    async (date?: string) => {
      setLoading(true);
      setError(null);
      setErrorLinks([]);
      try {
        const params = new URLSearchParams({
          enrolment: advocate.enrolmentNumber,
          name: advocate.fullName,
        });
        if (advocate.state) params.set("state", advocate.state);
        if (date) params.set("date", date);

        const res = await fetch(`/api/advocates/cases?${params.toString()}`);
        const rawText = await res.text();
        let json: (AdvocateCasesResponse & { error?: string; detail?: string }) | null = null;
        try {
          json = JSON.parse(rawText) as AdvocateCasesResponse & {
            error?: string;
            detail?: string;
          };
        } catch {
          if (res.status === 404) {
            setError(
              "The /api/advocates/cases endpoint returned 404. Restart the backend server (npm run dev) so it loads the latest server/index.js."
            );
          } else {
            setError(`Court cases API returned HTTP ${res.status}. Please try again.`);
          }
          return;
        }
        if (!res.ok || !json?.ok) {
          setError(json?.detail || json?.error || "Could not load cases from court site.");
          setErrorLinks(json?.officialLinks || []);
          return;
        }
        setData(json);
        if (json.selectedDate) setSelectedDate(json.selectedDate);
      } catch {
        setError("Could not reach the cases API. Please try again.");
      } finally {
        setLoading(false);
      }
    },
    [advocate.enrolmentNumber, advocate.fullName, advocate.state]
  );

  useEffect(() => {
    void fetchCases();
  }, [fetchCases]);

  const handleDateSelect = (date: string) => {
    setSelectedDate(date);
    setFilterQuery("");
    void fetchCases(date);
  };

  const filteredCases = useMemo(() => {
    if (!data?.cases) return [];
    const q = filterQuery.trim().toLowerCase();
    if (!q) return data.cases;
    return data.cases.filter(
      (c) =>
        c.caseNo.toLowerCase().includes(q) ||
        c.parties.toLowerCase().includes(q) ||
        c.bench.toLowerCase().includes(q) ||
        c.courtHall.toLowerCase().includes(q) ||
        c.list.toLowerCase().includes(q)
    );
  }, [data, filterQuery]);

  const officialLinks = data?.officialLinks || errorLinks;

  return (
    <section className="details-section cases-section">
      <div className="details-card cases-card">
        <button type="button" className="back-btn" onClick={onBack}>
          &larr; Back to Advocate Profile
        </button>

        <div className="cases-header">
          <div>
            <h1>Court Cases</h1>
            <p className="cases-subtitle">
              <strong>{advocate.fullName}</strong> &middot;{" "}
              <span className="enrolment-badge inline">{advocate.enrolmentNumber}</span>
            </p>
            {data?.matchedAdvocate && (
              <p className="cases-matched">
                Matched court registry: <strong>{data.matchedAdvocate.label}</strong> (Code{" "}
                {data.matchedAdvocate.code})
              </p>
            )}
          </div>
          {data?.court && <span className="court-pill">{data.court}</span>}
        </div>

        {(data?.availableDates?.length || selectedDate) ? (
          <div className="cases-controls">
            <div className="date-picker-group">
              <label htmlFor="case-date">Cause list date</label>
              <div className="date-row">
                <input
                  id="case-date"
                  type="date"
                  value={selectedDate}
                  onChange={(e) => {
                    if (e.target.value) handleDateSelect(e.target.value);
                  }}
                />
                {data?.availableDates && data.availableDates.length > 0 && (
                  <div className="date-chips">
                    {data.availableDates.slice(0, 5).map((d) => (
                      <button
                        key={d}
                        type="button"
                        className={`date-chip ${selectedDate === d ? "active" : ""}`}
                        onClick={() => handleDateSelect(d)}
                        disabled={loading}
                      >
                        {formatDisplayDate(d)}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {data && data.cases.length > 0 && (
              <div className="input-group cases-filter">
                <label htmlFor="case-filter">Filter loaded cases</label>
                <input
                  id="case-filter"
                  type="text"
                  placeholder="Case no, party name, bench, court hall..."
                  value={filterQuery}
                  onChange={(e) => setFilterQuery(e.target.value)}
                />
              </div>
            )}
          </div>
        ) : null}

        {loading && (
          <div className="empty-state">
            <div className="spinner" />
            <h2>Fetching cases from court portal...</h2>
            <p>
              Checking court listings for <strong>{advocate.fullName}</strong>. This may take a
              few seconds.
            </p>
          </div>
        )}

        {!loading && error && (
          <div className="cases-notice error">
            <strong>Unable to fetch live cases:</strong> {error}
          </div>
        )}

        {!loading && !error && data && (
          <>
            {data.cases.length > 0 ? (
              <>
                <div className="cases-summary">
                  <span>
                    Showing <strong>{filteredCases.length}</strong> of{" "}
                    <strong>{data.totalCount}</strong> listed case
                    {data.totalCount === 1 ? "" : "s"}
                    {data.selectedDate ? ` on ${formatDisplayDate(data.selectedDate)}` : ""}
                  </span>
                  {data.truncated && (
                    <span className="truncated-note">
                      (first {data.cases.length} shown — check court portal for full list)
                    </span>
                  )}
                </div>

                {filteredCases.length === 0 ? (
                  <div className="cases-notice">No loaded cases match "{filterQuery}".</div>
                ) : (
                  <div className="cases-list">
                    {filteredCases.map((c, idx) => (
                      <article className="case-item" key={`${c.caseNo}-${c.itemNo}-${idx}`}>
                        <div className="case-item-top">
                          <h3 className="case-number">{c.caseNo}</h3>
                          <div className="case-badges">
                            {c.courtHall && (
                              <span className="case-badge hall">Hall {c.courtHall}</span>
                            )}
                            {c.itemNo && (
                              <span className="case-badge item">Item {c.itemNo}</span>
                            )}
                          </div>
                        </div>
                        <p className="case-parties">
                          {c.petitioner && c.respondent ? (
                            <>
                              <strong>{c.petitioner}</strong>{" "}
                              <span className="vs-label">vs</span>{" "}
                              <strong>{c.respondent}</strong>
                            </>
                          ) : (
                            c.parties
                          )}
                        </p>
                        <div className="case-meta">
                          {c.bench && <span>{c.bench}</span>}
                          {c.list && <span className="case-list-tag">{c.list}</span>}
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <div className="cases-notice">
                {data.message || "No cases found for the selected date."}
              </div>
            )}
          </>
        )}

        {officialLinks.length > 0 && (
          <div className="sources cases-official">
            <h3>Official Court Portals (Full Pending &amp; Disposed History)</h3>
            <p className="cases-official-note">
              Full multi-year case status and orders on official court sites require completing
              a CAPTCHA directly on the court website. Open a portal below to search{" "}
              <strong>{advocate.fullName}</strong> ({advocate.enrolmentNumber}):
            </p>
            <ul className="official-portal-list">
              {officialLinks.map((link) => (
                <li key={link.url}>
                  <a href={link.url} target="_blank" rel="noreferrer">
                    {link.name} &nearr;
                  </a>
                  <span className="source-note-inline"> — {link.note}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}

import { useCallback, useEffect, useMemo, useState } from "react";
import type {
  Advocate,
  AdvocateCasesResponse,
  CaseDetail,
  CaseDetailResponse,
} from "../data/advocates";

interface AdvocateCasesProps {
  advocate: Advocate;
  onBack: () => void;
}

function formatDisplayDate(raw?: string): string {
  if (!raw) return "";
  const iso = raw.slice(0, 10);
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : raw;
}

function statusClass(status?: string): string {
  const s = (status || "").toLowerCase();
  if (s.includes("pending") || s.includes("admitted") || s.includes("active")) return "pending";
  if (s.includes("disposed") || s.includes("dismissed") || s.includes("decided")) return "disposed";
  return "neutral";
}

export function AdvocateCases({ advocate, onBack }: AdvocateCasesProps) {
  const [data, setData] = useState<AdvocateCasesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sourceMode, setSourceMode] = useState<"auto" | "causelist">("auto");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [page, setPage] = useState(1);
  const [selectedDate, setSelectedDate] = useState("");
  const [filterQuery, setFilterQuery] = useState("");
  const [includePreEnrolment, setIncludePreEnrolment] = useState(false);

  // Case detail drawer state
  const [selectedCnr, setSelectedCnr] = useState<string | null>(null);
  const [detail, setDetail] = useState<CaseDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const fetchCases = useCallback(
    async (opts?: {
      date?: string;
      source?: "auto" | "causelist";
      status?: string;
      page?: number;
      includePreEnrolment?: boolean;
    }) => {
      const targetSource = opts?.source ?? sourceMode;
      const targetStatus = opts?.status ?? statusFilter;
      const targetPage = opts?.page ?? page;
      const targetDate = opts?.date ?? (targetSource === "causelist" ? selectedDate : "");
      const targetIncludePre = opts?.includePreEnrolment ?? includePreEnrolment;

      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({
          enrolment: advocate.enrolmentNumber,
          name: advocate.fullName,
        });
        if (advocate.state) params.set("state", advocate.state);
        if (advocate.enrolmentDate) params.set("enrolmentDate", advocate.enrolmentDate);
        if (targetSource === "causelist") params.set("source", "causelist");
        if (targetSource !== "causelist") {
          params.set("page", String(targetPage));
          if (targetStatus && targetStatus !== "ALL") params.set("status", targetStatus);
          if (targetIncludePre) params.set("includePreEnrolment", "1");
        }
        if (targetDate) params.set("date", targetDate);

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
    [advocate.enrolmentDate, advocate.enrolmentNumber, advocate.fullName, advocate.state, includePreEnrolment, page, selectedDate, sourceMode, statusFilter]
  );

  useEffect(() => {
    setIncludePreEnrolment(false);
    void fetchCases({ page: 1, status: "ALL", source: "auto", date: "", includePreEnrolment: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [advocate.enrolmentNumber, advocate.fullName, advocate.state, advocate.enrolmentDate]);

  const handleOpenCaseDetail = async (cnr: string) => {
    setSelectedCnr(cnr);
    setDetail(null);
    setDetailError(null);
    setDetailLoading(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
    try {
      const res = await fetch(`/api/cases/${encodeURIComponent(cnr)}`);
      const json = (await res.json()) as CaseDetailResponse;
      if (!res.ok || !json.ok || !json.detail) {
        setDetailError(json.error || "Could not load full case details.");
        return;
      }
      setDetail(json.detail);
    } catch {
      setDetailError("Could not reach the case detail API.");
    } finally {
      setDetailLoading(false);
    }
  };

  const handleCloseDetail = () => {
    setSelectedCnr(null);
    setDetail(null);
    setDetailError(null);
  };

  const handleSwitchSource = (next: "auto" | "causelist") => {
    setSourceMode(next);
    setFilterQuery("");
    setPage(1);
    setStatusFilter("ALL");
    void fetchCases({ source: next, page: 1, status: "ALL", date: "" });
  };

  const handleStatusChange = (nextStatus: string) => {
    setStatusFilter(nextStatus);
    setPage(1);
    setFilterQuery("");
    void fetchCases({ status: nextStatus, page: 1, source: "auto" });
  };

  const handlePageChange = (nextPage: number) => {
    setPage(nextPage);
    setFilterQuery("");
    void fetchCases({ page: nextPage, source: "auto", status: statusFilter });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleDateSelect = (date: string) => {
    setSelectedDate(date);
    setFilterQuery("");
    void fetchCases({ date, source: "causelist" });
  };

  const filteredCases = useMemo(() => {
    if (!data?.cases) return [];
    const q = filterQuery.trim().toLowerCase();
    if (!q) return data.cases;
    return data.cases.filter(
      (c) =>
        c.caseNo.toLowerCase().includes(q) ||
        (c.cnr || "").toLowerCase().includes(q) ||
        c.parties.toLowerCase().includes(q) ||
        (c.courtName || "").toLowerCase().includes(q) ||
        c.bench.toLowerCase().includes(q) ||
        c.courtHall.toLowerCase().includes(q) ||
        c.list.toLowerCase().includes(q)
    );
  }, [data, filterQuery]);

  const statusEntries = useMemo(() => {
    if (!data?.statusCounts) return [];
    return Object.entries(data.statusCounts).sort((a, b) => b[1] - a[1]);
  }, [data?.statusCounts]);

  // --- Full Case Detail Sub-view ---
  if (selectedCnr) {
    return (
      <section className="details-section cases-section">
        <div className="details-card cases-card">
          <button type="button" className="back-btn" onClick={handleCloseDetail}>
            &larr; Back to Cases List
          </button>

          {detailLoading && (
            <div className="empty-state">
              <div className="spinner" />
              <h2>Loading full case details...</h2>
              <p>Fetching hearing history and orders for <strong>{selectedCnr}</strong>.</p>
            </div>
          )}

          {!detailLoading && detailError && (
            <div className="cases-notice error">
              <strong>Could not load case details:</strong> {detailError}
            </div>
          )}

          {!detailLoading && detail && (
            <>
              <div className="cases-header">
                <div>
                  <div className="case-title-row">
                    <h1>{detail.caseType ? `${detail.caseType} · ` : ""}{detail.caseNumber || detail.cnr}</h1>
                    {detail.caseStatus && (
                      <span className={`case-status-pill ${statusClass(detail.caseStatus)}`}>
                        {detail.caseStatus}
                      </span>
                    )}
                  </div>
                  <p className="cases-subtitle">
                    <span className="enrolment-badge inline">CNR: {detail.cnr}</span>
                    {detail.courtName && <span>{detail.courtName}</span>}
                  </p>
                  {detail.caseTypeSub && <p className="cases-matched">{detail.caseTypeSub}</p>}
                </div>
              </div>

              {detail.summary && (
                <div className="cases-notice case-summary-box">
                  <strong>Case Summary:</strong> {detail.summary}
                </div>
              )}

              <div className="details-grid">
                <div className="detail-group">
                  <h3>Case Dates &amp; Status</h3>
                  <dl>
                    {detail.filingDate && (
                      <div className="detail-row">
                        <dt>Filing Date</dt>
                        <dd>{formatDisplayDate(detail.filingDate)}</dd>
                      </div>
                    )}
                    {detail.registrationDate && (
                      <div className="detail-row">
                        <dt>Registration Date</dt>
                        <dd>{formatDisplayDate(detail.registrationDate)}</dd>
                      </div>
                    )}
                    {detail.firstHearingDate && (
                      <div className="detail-row">
                        <dt>First Hearing</dt>
                        <dd>{formatDisplayDate(detail.firstHearingDate)}</dd>
                      </div>
                    )}
                    {detail.nextHearingDate && (
                      <div className="detail-row">
                        <dt>Next Hearing</dt>
                        <dd>{formatDisplayDate(detail.nextHearingDate)}</dd>
                      </div>
                    )}
                    {detail.decisionDate && (
                      <div className="detail-row">
                        <dt>Decision Date</dt>
                        <dd>{formatDisplayDate(detail.decisionDate)}</dd>
                      </div>
                    )}
                    {detail.disposalType && (
                      <div className="detail-row">
                        <dt>Disposal Type</dt>
                        <dd>{detail.disposalType}</dd>
                      </div>
                    )}
                    {detail.purpose && (
                      <div className="detail-row">
                        <dt>Purpose / Stage</dt>
                        <dd>{detail.purpose}</dd>
                      </div>
                    )}
                    {typeof detail.caseDurationDays === "number" && detail.caseDurationDays > 0 && (
                      <div className="detail-row">
                        <dt>Duration</dt>
                        <dd>{detail.caseDurationDays} days</dd>
                      </div>
                    )}
                  </dl>
                </div>

                <div className="detail-group">
                  <h3>Parties &amp; Advocates</h3>
                  <dl>
                    {detail.petitioners.length > 0 && (
                      <div className="detail-row">
                        <dt>Petitioner(s)</dt>
                        <dd>{detail.petitioners.join(", ")}</dd>
                      </div>
                    )}
                    {detail.petitionerAdvocates.length > 0 && (
                      <div className="detail-row">
                        <dt>Pet. Advocate(s)</dt>
                        <dd>{detail.petitionerAdvocates.join(", ")}</dd>
                      </div>
                    )}
                    {detail.respondents.length > 0 && (
                      <div className="detail-row">
                        <dt>Respondent(s)</dt>
                        <dd>{detail.respondents.join(", ")}</dd>
                      </div>
                    )}
                    {detail.respondentAdvocates.length > 0 && (
                      <div className="detail-row">
                        <dt>Resp. Advocate(s)</dt>
                        <dd>{detail.respondentAdvocates.join(", ")}</dd>
                      </div>
                    )}
                    {detail.judges.length > 0 && (
                      <div className="detail-row">
                        <dt>Judge(s)</dt>
                        <dd>{detail.judges.join(", ")}</dd>
                      </div>
                    )}
                  </dl>
                </div>
              </div>

              {detail.files.length > 0 && (
                <div className="sources cases-detail-block">
                  <h3>Orders &amp; Judgments ({detail.files.length})</h3>
                  <ul>
                    {detail.files.map((f, i) => (
                      <li key={i}>
                        {f.url ? (
                          <a href={f.url} target="_blank" rel="noreferrer">
                            {f.title || "Order PDF"} &nearr;
                          </a>
                        ) : (
                          <strong>{f.title}</strong>
                        )}
                        {f.date && (
                          <span className="source-note-inline"> — {formatDisplayDate(f.date)}</span>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {detail.hearings.length > 0 && (
                <div className="cases-detail-block">
                  <h3 className="block-title">Hearing History ({detail.hearings.length})</h3>
                  <div className="hearing-timeline">
                    {detail.hearings.map((h, i) => (
                      <div className="hearing-row" key={i}>
                        <div className="hearing-date">
                          {formatDisplayDate(h.businessOnDate || h.hearingDate) || "—"}
                        </div>
                        <div className="hearing-body">
                          <div className="hearing-purpose">{h.purposeOfListing || "Hearing"}</div>
                          <div className="hearing-meta">
                            {h.judge && <span>{h.judge}</span>}
                            {h.hearingDate && h.businessOnDate && h.hearingDate !== h.businessOnDate && (
                              <span>Next: {formatDisplayDate(h.hearingDate)}</span>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </section>
    );
  }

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
          {data?.provider && data.provider !== "none" && (
            <span className="court-pill">
              {data.provider === "ecourtsindia"
                ? "eCourtsIndia Live API"
                : "High Court of Kerala Cause List"}
            </span>
          )}
        </div>

        {/* Source tabs for Kerala advocates when eCourtsIndia is also available */}
        {data?.ecourtsAvailable && data?.keralaCauselistAvailable && (
          <div className="source-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={data.provider === "ecourtsindia"}
              className={`source-tab ${data.provider === "ecourtsindia" ? "active" : ""}`}
              onClick={() => handleSwitchSource("auto")}
              disabled={loading}
            >
              All Courts (eCourtsIndia)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={data.provider === "kerala-hc-causelist"}
              className={`source-tab ${data.provider === "kerala-hc-causelist" ? "active" : ""}`}
              onClick={() => handleSwitchSource("causelist")}
              disabled={loading}
            >
              Daily Cause List (Kerala HC)
            </button>
          </div>
        )}

        {/* Controls */}
        <div className="cases-controls">
          {data?.provider === "ecourtsindia" && statusEntries.length > 0 && (
            <div className="status-chips">
              <button
                type="button"
                className={`date-chip ${statusFilter === "ALL" ? "active" : ""}`}
                onClick={() => handleStatusChange("ALL")}
                disabled={loading}
              >
                All
              </button>
              {statusEntries.map(([st, count]) => (
                <button
                  key={st}
                  type="button"
                  className={`date-chip ${statusFilter === st ? "active" : ""}`}
                  onClick={() => handleStatusChange(st)}
                  disabled={loading}
                >
                  {st} ({count})
                </button>
              ))}
            </div>
          )}

          {data?.provider === "kerala-hc-causelist" && (data.availableDates.length > 0 || selectedDate) && (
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
                {data.availableDates.length > 0 && (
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
          )}

          {data && data.cases.length > 0 && (
            <div className="input-group cases-filter">
              <label htmlFor="case-filter">Filter loaded cases</label>
              <input
                id="case-filter"
                type="text"
                placeholder="Case no, CNR, party name, court, bench..."
                value={filterQuery}
                onChange={(e) => setFilterQuery(e.target.value)}
              />
            </div>
          )}
        </div>

        {loading && (
          <div className="empty-state">
            <div className="spinner" />
            <h2>Fetching cases from court records...</h2>
            <p>
              Searching cases for <strong>{advocate.fullName}</strong>. This may take a few seconds.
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
                    <strong>{data.totalCount}</strong> case
                    {data.totalCount === 1 ? "" : "s"}
                    {data.provider === "kerala-hc-causelist" && data.selectedDate
                      ? ` on ${formatDisplayDate(data.selectedDate)}`
                      : ""}
                    {data.totalPages && data.totalPages > 1
                      ? ` (Page ${data.page || 1} of ${data.totalPages})`
                      : ""}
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
                      <article
                        className={`case-item ${c.cnr ? "clickable" : ""}`}
                        key={`${c.cnr || c.caseNo}-${c.itemNo}-${idx}`}
                      >
                        <div className="case-item-top">
                          <h3 className="case-number">{c.caseNo}</h3>
                          <div className="case-badges">
                            {c.matchType === "enrolment" && (
                              <span
                                className="case-badge verified"
                                title={`Matched exact enrolment number ${c.matchedValue || advocate.enrolmentNumber}`}
                              >
                                &#10003; Verified ({c.matchedValue || advocate.enrolmentNumber})
                              </span>
                            )}
                            {c.matchType === "name" && (
                              <span
                                className="case-badge namematch"
                                title="Matched exact advocate name in this state"
                              >
                                Exact Name Match
                              </span>
                            )}
                            {c.matchType === "cocounsel" && (
                              <span
                                className="case-badge cocounsel"
                                title="Listed as counsel / co-counsel in the High Court order text (BY ADVS)"
                              >
                                HC Order Counsel
                              </span>
                            )}
                            {c.caseStatus && (
                              <span className={`case-status-pill ${statusClass(c.caseStatus)}`}>
                                {c.caseStatus}
                              </span>
                            )}
                            {c.courtHall && (
                              <span className="case-badge hall">Hall {c.courtHall}</span>
                            )}
                            {c.itemNo && (
                              <span className="case-badge item">Item {c.itemNo}</span>
                            )}
                          </div>
                        </div>

                        {c.cnr && <div className="case-cnr">CNR: {c.cnr}</div>}

                        {c.courtName && <div className="case-court-name">{c.courtName}</div>}

                        {(c.matchType === "cocounsel" || c.matchType === "enrolment") &&
                          ((c.petitionerAdvocates && c.petitionerAdvocates.length > 0) ||
                            (c.respondentAdvocates && c.respondentAdvocates.length > 0)) && (
                            <div className="case-lead-counsel">
                              Lead counsel:{" "}
                              {[...(c.petitionerAdvocates || []), ...(c.respondentAdvocates || [])]
                                .slice(0, 2)
                                .join(", ")}
                            </div>
                          )}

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
                          {c.filingDate && <span>Filed: {formatDisplayDate(c.filingDate)}</span>}
                          {c.nextHearingDate && c.caseStatus !== "DISPOSED" && (
                            <span>Next hearing: {formatDisplayDate(c.nextHearingDate)}</span>
                          )}
                          {c.decisionDate && (
                            <span>Decided: {formatDisplayDate(c.decisionDate)}</span>
                          )}
                          {c.bench && !c.courtName && <span>{c.bench}</span>}
                          {c.list && data.provider !== "ecourtsindia" && !c.caseStatus && (
                            <span className="case-list-tag">{c.list}</span>
                          )}
                          {typeof c.hearingCount === "number" && c.hearingCount > 0 && (
                            <span>{c.hearingCount} hearings</span>
                          )}
                          {typeof c.orderCount === "number" && c.orderCount > 0 && (
                            <span>{c.orderCount} orders</span>
                          )}
                          {typeof c.judgmentCount === "number" && c.judgmentCount > 0 && (
                            <span>{c.judgmentCount} judgments</span>
                          )}
                        </div>

                        {c.cnr && (
                          <div className="case-item-footer">
                            <button
                              type="button"
                              className="case-detail-btn"
                              onClick={() => handleOpenCaseDetail(c.cnr!)}
                            >
                              View Case Details &amp; Hearing History &rarr;
                            </button>
                          </div>
                        )}
                      </article>
                    ))}
                  </div>
                )}

                {data.totalPages && data.totalPages > 1 && (
                  <div className="pagination-row">
                    <button
                      type="button"
                      className="back-btn pagination-btn"
                      disabled={!data.hasPreviousPage || loading}
                      onClick={() => handlePageChange((data.page || 1) - 1)}
                    >
                      &larr; Previous
                    </button>
                    <span className="pagination-info">
                      Page {data.page || 1} of {data.totalPages}
                    </span>
                    <button
                      type="button"
                      className="back-btn pagination-btn"
                      disabled={!data.hasNextPage || loading}
                      onClick={() => handlePageChange((data.page || 1) + 1)}
                    >
                      Next &rarr;
                    </button>
                  </div>
                )}
              </>
            ) : (
              <div className="cases-notice">
                {data.message || "No cases found."}
              </div>
            )}

            {data.provider === "ecourtsindia" &&
              data.enrolmentYear &&
              (data.hiddenPreEnrolmentCount || 0) > 0 && (
                <div className="pre-enrolment-bar">
                  <span>
                    {includePreEnrolment
                      ? `Showing ${data.hiddenPreEnrolmentCount} name-only match${data.hiddenPreEnrolmentCount === 1 ? "" : "es"} filed before ${data.enrolmentYear} (enrolment year).`
                      : `${data.hiddenPreEnrolmentCount} name-only match${data.hiddenPreEnrolmentCount === 1 ? "" : "es"} filed before ${data.enrolmentYear} (enrolment year) hidden.`}
                  </span>
                  <button
                    type="button"
                    className="case-detail-btn"
                    onClick={() => {
                      const next = !includePreEnrolment;
                      setIncludePreEnrolment(next);
                      setPage(1);
                      void fetchCases({
                        includePreEnrolment: next,
                        page: 1,
                        source: "auto",
                        status: statusFilter,
                      });
                    }}
                  >
                    {includePreEnrolment ? "Hide pre-enrolment" : "Show anyway"}
                  </button>
                </div>
              )}
          </>
        )}

      </div>
    </section>
  );
}

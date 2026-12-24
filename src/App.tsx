import { useMemo, useState } from "react";
import { SearchBar } from "./components/SearchBar";
import { AdvocateDetails } from "./components/AdvocateDetails";
import { AdvocateCases } from "./components/AdvocateCases";
import { AdvocateCard } from "./components/AdvocateCard";
import { demoAdvocates, searchAdvocates } from "./data/advocates";
import type { Advocate, LookupAttempt, LookupResponse } from "./data/advocates";
import "./App.css";

const CUSTOM_KEY = "advocate-registry-custom-data";

function loadCustom(): Advocate[] {
  try {
    const raw = localStorage.getItem(CUSTOM_KEY);
    return raw ? (JSON.parse(raw) as Advocate[]) : [];
  } catch {
    return [];
  }
}

export default function App() {
  const [view, setView] = useState<"search" | "details" | "cases" | "browse">("search");
  const [searchedValue, setSearchedValue] = useState("");
  const [advocate, setAdvocate] = useState<Advocate | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [loading, setLoading] = useState(false);
  const [attempts, setAttempts] = useState<LookupAttempt[]>([]);
  const [browseQuery, setBrowseQuery] = useState("");
  const [custom, setCustom] = useState<Advocate[]>(loadCustom);

  const directory = useMemo(() => [...custom, ...demoAdvocates], [custom]);

  const handleSearch = async (enrolmentNumber: string) => {
    setSearchedValue(enrolmentNumber);
    setView("details");
    setLoading(true);
    setNotFound(false);
    setAdvocate(null);
    setAttempts([]);

    // Check imported data first (instant)
    const local = custom.find(
      (a) => a.enrolmentNumber.trim().toLowerCase() === enrolmentNumber.trim().toLowerCase()
    );
    if (local) {
      setAdvocate(local);
      setLoading(false);
      return;
    }

    try {
      const res = await fetch(
        `/api/advocates/lookup?enrolment=${encodeURIComponent(enrolmentNumber)}`
      );
      const data = (await res.json()) as LookupResponse;
      setAttempts(data.attempts || []);
      if (data.found && data.advocate) {
        setAdvocate(data.advocate);
        setNotFound(false);
      } else {
        setNotFound(true);
      }
    } catch {
      setNotFound(true);
      setAttempts([
        { source: "Lookup API", status: "unavailable", reason: "make sure the backend server is running" },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleBrowse = () => {
    setView("browse");
    setAdvocate(null);
    setNotFound(false);
    setLoading(false);
  };

  const handleViewCases = (selected: Advocate) => {
    setAdvocate(selected);
    setView("cases");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleBackToDetails = () => {
    setView("details");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleBack = () => {
    setView("search");
    setAdvocate(null);
    setNotFound(false);
  };

  const handleImport = (records: Advocate[]) => {
    setCustom(records);
    localStorage.setItem(CUSTOM_KEY, JSON.stringify(records));
  };

  const filteredAdvocates = searchAdvocates(browseQuery, directory);

  return (
    <div className="app">
      <header className="app-header">
        <div className="container">
          <div className="logo">⚖️ Advocate Registry</div>
          <div className="tagline">Bar Enrolment Number Search &amp; Verification</div>
        </div>
      </header>

      <main className="container">
        {view === "search" && (
          <SearchBar
            onSearch={handleSearch}
            onBrowse={handleBrowse}
            onImport={handleImport}
            loading={loading}
            customCount={custom.length}
          />
        )}

        {view === "details" && (
          <AdvocateDetails
            advocate={advocate}
            notFound={notFound}
            loading={loading}
            searchedValue={searchedValue}
            attempts={attempts}
            onBack={handleBack}
            onViewCases={handleViewCases}
          />
        )}

        {view === "cases" && advocate && (
          <AdvocateCases advocate={advocate} onBack={handleBackToDetails} />
        )}

        {view === "browse" && (
          <section className="browse-section">
            <div className="browse-header">
              <button type="button" className="back-btn" onClick={handleBack}>
                &larr; Back to Search
              </button>
              <h2>Advocate Directory</h2>
            </div>
            <div className="input-group browse-input">
              <label htmlFor="browse">Search directory</label>
              <input
                id="browse"
                type="text"
                placeholder="Search by name, enrolment, state..."
                value={browseQuery}
                onChange={(e) => setBrowseQuery(e.target.value)}
              />
            </div>
            <div className="card-grid">
              {filteredAdvocates.length === 0 ? (
                <div className="empty-state">
                  <div className="empty-icon">&#128695;</div>
                  <p>No advocates match your search.</p>
                </div>
              ) : (
                filteredAdvocates.map((a) => (
                  <AdvocateCard
                    key={`${a.enrolmentNumber}-${a.fullName}`}
                    advocate={a}
                    onSelect={handleSearch}
                  />
                ))
              )}
            </div>
          </section>
        )}
      </main>

      <footer className="app-footer">
        <div className="container">
          <p>
            &copy; {new Date().getFullYear()} Advocate Registry. Verify details with the
            respective State Bar Council.
          </p>
        </div>
      </footer>
    </div>
  );
}

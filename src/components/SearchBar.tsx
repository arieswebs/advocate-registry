import { useRef, useState } from "react";
import type { Advocate } from "../data/advocates";

interface SearchBarProps {
  onSearch: (enrolmentNumber: string) => void;
  onBrowse: () => void;
  onImport: (advocates: Advocate[]) => void;
  loading: boolean;
  customCount: number;
}

export function SearchBar({
  onSearch,
  onBrowse,
  onImport,
  loading,
  customCount,
}: SearchBarProps) {
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    const trimmed = value.trim();
    if (!trimmed) {
      setError("Please enter a bar enrolment number.");
      return;
    }
    onSearch(trimmed);
  };

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError("");
    try {
      const text = await file.text();
      let records: Advocate[];
      if (file.name.toLowerCase().endsWith(".json")) {
        const parsed = JSON.parse(text);
        records = Array.isArray(parsed) ? parsed : [parsed];
      } else {
        records = parseCsv(text);
      }
      if (!records.length || !records[0].enrolmentNumber) {
        setError("File must contain an 'enrolmentNumber' column (or field).");
        return;
      }
      onImport(records);
    } catch {
      setError("Could not read that file. Use a valid CSV or JSON file.");
    }
    e.target.value = "";
  };

  return (
    <section className="search-section">
      <div className="search-card">
        <div className="search-header">
          <h1>Advocate Registry</h1>
          <p>Search by Bar Enrolment Number</p>
        </div>
        <form className="search-form" onSubmit={handleSubmit}>
          <div className="input-group">
            <label htmlFor="enrolment">Enrolment Number</label>
            <div className="input-row">
              <input
                id="enrolment"
                type="text"
                inputMode="text"
                enterKeyHint="search"
                placeholder="e.g. K/003560/2022 or MP/1/2011"
                value={value}
                onChange={(e) => setValue(e.target.value)}
                autoComplete="off"
                spellCheck={false}
                autoFocus
              />
              <button type="submit" className="search-btn" disabled={!value.trim() || loading}>
                {loading ? "Searching..." : "Search"}
              </button>
            </div>
          </div>
          {error && <p className="error-msg">{error}</p>}
        </form>
        <div className="quick-actions">
          <div className="action-row">
            <button type="button" className="browse-btn" onClick={onBrowse}>
              Browse Directory
            </button>
            <button type="button" className="browse-btn" onClick={() => fileRef.current?.click()}>
              Import CSV / JSON{customCount > 0 ? ` (${customCount})` : ""}
            </button>
            <input
              ref={fileRef}
              type="file"
              accept=".csv,.json"
              onChange={handleFile}
              hidden
            />
          </div>
          <div className="examples">
            <span className="examples-label">Examples:</span>
            {["K/003560/2022", "K/000050/2022", "K/001000/2024", "MP/1/2011", "UP01698/76"].map((ex) => (
              <button
                key={ex}
                type="button"
                className="example-chip"
                onClick={() => {
                  setValue(ex);
                  onSearch(ex);
                }}
              >
                {ex}
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

function parseCsv(text: string): Advocate[] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return [];
  const headers = splitCsvLine(lines[0]).map((h) => h.trim());
  return lines.slice(1).map((line) => {
    const cells = splitCsvLine(line);
    const obj: Record<string, string> = {};
    headers.forEach((h, i) => {
      obj[h] = (cells[i] || "").trim();
    });
    return {
      ...obj,
      custom: true,
      sources: [{ name: "Imported file", url: "", note: "User-supplied data" }],
    } as unknown as Advocate;
  });
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') {
      if (quoted && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else quoted = !quoted;
    } else if (c === "," && !quoted) {
      out.push(cur);
      cur = "";
    } else cur += c;
  }
  out.push(cur);
  return out;
}

import type { Advocate } from "../data/advocates";

interface AdvocateCardProps {
  advocate: Advocate;
  onSelect: (enrolmentNumber: string) => void;
}

export function AdvocateCard({ advocate, onSelect }: AdvocateCardProps) {
  const status = advocate.status || "Unknown";
  const statusColor =
    status === "Active"
      ? "#22c55e"
      : status === "Suspended"
      ? "#eab308"
      : status === "Retired"
      ? "#ef4444"
      : "#64748b";
  const initials = advocate.fullName
    .split(" ")
    .filter(Boolean)
    .map((n) => n[0])
    .join("")
    .toUpperCase()
    .slice(0, 2);

  const activate = () => onSelect(advocate.enrolmentNumber);

  return (
    <article
      className="advocate-card"
      onClick={activate}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => e.key === "Enter" && activate()}
    >
      <div className="card-photo">
        {advocate.photoUrl ? (
          <img src={advocate.photoUrl} alt={advocate.fullName} loading="lazy" />
        ) : (
          <div className="card-initials">{initials}</div>
        )}
        <span className={`status-badge ${status.toLowerCase()}`} style={{ backgroundColor: statusColor }}>
          {status}
        </span>
      </div>
      <div className="card-body">
        <h3>{advocate.fullName}</h3>
        <p className="enrolment">{advocate.enrolmentNumber}</p>
        {advocate.practiceArea && <p className="practice">{advocate.practiceArea}</p>}
        <div className="card-meta">
          {[advocate.state, advocate.district, advocate.barCouncil].filter(Boolean).map((item, i) => (
            <span key={i}>
              {i > 0 && <span> · </span>}
              {item}
            </span>
          ))}
        </div>
      </div>
      <div className="card-footer">
        <span className="view-btn">View Details &rarr;</span>
      </div>
    </article>
  );
}

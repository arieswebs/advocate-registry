export type AdvocateStatus = "Active" | "Suspended" | "Retired" | "Unknown";

export interface DataSource {
  name: string;
  url: string;
  note?: string;
}

export interface Advocate {
  enrolmentNumber: string;
  fullName: string;
  fatherName?: string;
  dateOfBirth?: string;
  age?: number;
  gender?: string;
  category?: string;
  barCouncil?: string;
  state?: string;
  enrolmentDate?: string;
  qualification?: string;
  practiceArea?: string;
  officeAddress?: string;
  district?: string;
  barAssociation?: string;
  chamber?: string;
  mobile?: string;
  email?: string;
  photoUrl?: string;
  status?: AdvocateStatus;
  certificateNumber?: string;
  sources?: DataSource[];
  custom?: boolean;
}

export interface LookupAttempt {
  source: string;
  status: "matched" | "not-found" | "unavailable";
  reason?: string;
}

export interface LookupResponse {
  found: boolean;
  advocate?: Advocate;
  enrolmentNumber?: string;
  attempts?: LookupAttempt[];
  error?: string;
  cached?: boolean;
}

export interface CourtCase {
  itemNo: string;
  courtHall: string;
  bench: string;
  list: string;
  caseNo: string;
  parties: string;
  petitioner: string;
  respondent: string;
  date: string;
  source: string;
}

export interface OfficialCourtLink {
  name: string;
  url: string;
  note: string;
}

export interface AdvocateCasesResponse {
  ok: boolean;
  enrolmentNumber: string;
  advocateName: string;
  court: string;
  matchedAdvocate?: {
    code: string;
    label: string;
    enrolment: string;
  } | null;
  selectedDate: string;
  availableDates: string[];
  cases: CourtCase[];
  totalCount: number;
  truncated: boolean;
  message?: string;
  officialLinks: OfficialCourtLink[];
  cached?: boolean;
}

import demoJson from "./advocates.json";
export const demoAdvocates: Advocate[] = demoJson as Advocate[];

const normalize = (s: string) => s.trim().toUpperCase().replace(/\s+/g, "");

export const getAdvocateByEnrolment = (enrolmentNumber: string): Advocate | undefined => {
  return demoAdvocates.find(
    (a) => normalize(a.enrolmentNumber) === normalize(enrolmentNumber)
  );
};

export const searchAdvocates = (query: string, list: Advocate[] = demoAdvocates): Advocate[] => {
  const q = query.trim().toLowerCase();
  if (!q) return list;
  return list.filter(
    (a) =>
      a.enrolmentNumber.toLowerCase().includes(q) ||
      a.fullName.toLowerCase().includes(q) ||
      (a.state || "").toLowerCase().includes(q) ||
      (a.barCouncil || "").toLowerCase().includes(q)
  );
};

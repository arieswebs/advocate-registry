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
  cnr?: string;
  itemNo: string;
  courtHall: string;
  courtName?: string;
  caseType?: string;
  caseStatus?: string;
  bench: string;
  list: string;
  caseNo: string;
  filingNumber?: string;
  filingDate?: string;
  registrationNumber?: string;
  registrationDate?: string;
  nextHearingDate?: string;
  lastHearingDate?: string;
  decisionDate?: string;
  caseCategory?: string;
  actsAndSections?: string[];
  judges?: string[];
  petitioners?: string[];
  respondents?: string[];
  petitionerAdvocates?: string[];
  respondentAdvocates?: string[];
  parties: string;
  petitioner: string;
  respondent: string;
  date: string;
  hearingCount?: number;
  orderCount?: number;
  judgmentCount?: number;
  hasOrders?: boolean;
  hasJudgments?: boolean;
  stateCode?: string;
  matchType?: "enrolment" | "name" | "cocounsel" | "causelist";
  matchedValue?: string;
  source: string;
}

export interface OfficialCourtLink {
  name: string;
  url: string;
  note: string;
}

export interface AdvocateCasesResponse {
  ok: boolean;
  provider: "ecourtsindia" | "kerala-hc-causelist" | "none";
  keralaCauselistAvailable?: boolean;
  ecourtsAvailable?: boolean;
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
  page?: number;
  pageSize?: number;
  totalPages?: number;
  hasNextPage?: boolean;
  hasPreviousPage?: boolean;
  activeStatus?: string;
  statusCounts?: Record<string, number>;
  enrolmentYear?: number;
  hiddenPreEnrolmentCount?: number;
  truncated: boolean;
  message?: string;
  officialLinks: OfficialCourtLink[];
  cached?: boolean;
}

export interface CaseHearing {
  judge?: string;
  businessOnDate?: string;
  hearingDate?: string;
  purposeOfListing?: string;
}

export interface CaseOrderFile {
  title?: string;
  url?: string;
  date?: string;
  type?: string;
}

export interface CaseDetail {
  cnr: string;
  caseNumber?: string;
  caseType?: string;
  caseTypeSub?: string;
  caseStatus?: string;
  disposalType?: string;
  courtName?: string;
  district?: string;
  state?: string;
  filingNumber?: string;
  filingDate?: string;
  registrationNumber?: string;
  registrationDate?: string;
  firstHearingDate?: string;
  lastHearingDate?: string;
  nextHearingDate?: string;
  decisionDate?: string;
  purpose?: string;
  judges: string[];
  petitioners: string[];
  petitionerAdvocates: string[];
  respondents: string[];
  respondentAdvocates: string[];
  hearingCount?: number;
  caseDurationDays?: number;
  hearings: CaseHearing[];
  files: CaseOrderFile[];
  summary?: string;
}

export interface CaseDetailResponse {
  ok: boolean;
  detail?: CaseDetail;
  error?: string;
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

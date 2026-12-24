import express from "express";
import * as cheerio from "cheerio";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3001;
const app = express();

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const cache = new Map();
const CACHE_TTL = 30 * 60 * 1000; // 30 minutes

let demoAdvocates = [];
try {
  demoAdvocates = JSON.parse(
    fs.readFileSync(path.join(__dirname, "..", "src", "data", "advocates.json"), "utf8")
  );
} catch (err) {
  console.warn("Could not load demo advocates dataset:", err.message);
}

const strip = (s) => (s || "").replace(/\s+/g, " ").trim();

async function fetchText(url, opts = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeout || 15000);
  try {
    const res = await fetch(url, {
      ...opts,
      signal: controller.signal,
      headers: {
        "User-Agent": UA,
        Accept: "text/html,application/xhtml+xml,*/*;q=0.8",
        ...(opts.headers || {}),
      },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(url).hostname}`);
    return { text: await res.text(), url: res.url, res };
  } finally {
    clearTimeout(timer);
  }
}

function normalizeEnrolment(input) {
  return input.trim().toUpperCase().replace(/\s+/g, "");
}

function baseAdvocate(enrolment) {
  return {
    enrolmentNumber: enrolment,
    fullName: "",
    fatherName: "",
    dateOfBirth: "",
    gender: "",
    category: "",
    barCouncil: "",
    state: "",
    enrolmentDate: "",
    qualification: "",
    practiceArea: "",
    officeAddress: "",
    district: "",
    barAssociation: "",
    chamber: "",
    mobile: "",
    email: "",
    photoUrl: "",
    status: "Active",
    certificateNumber: "",
    sources: [],
  };
}

/* ------------------------------------------------------------------ */
/* 1. State Bar Council of Madhya Pradesh — full details + REAL PHOTO  */
/* ------------------------------------------------------------------ */
async function lookupMP(raw) {
  // MP/1/2011  or  MP1/2011  or  1/2011 (when MP implied)
  const m = raw.match(/^MP\/?(\d+)\/(\d{2,4})$/);
  if (!m) return null;
  const serial = m[1];
  let year = m[2];
  if (year.length === 2) year = "20" + year;
  const en = `${serial}/${year}`;
  const url = `https://sbcofmp.org.in/frmIntimation.aspx?en=${encodeURIComponent(en)}`;

  const { text } = await fetchText(url);
  const $ = cheerio.load(text);
  const name = strip($("#lblName").text());
  if (!name) return null;

  const adv = baseAdvocate(raw);
  adv.fullName = name.replace(/^(Shri|Smt|Ms|Adv\.?|Dr\.?)\s+/i, "");
  adv.fatherName = strip($("#lblfhname").text());
  adv.enrolmentNumber = strip($("#lblEnrollno").text()) || raw;
  adv.enrolmentDate = strip($("#lblEnrolldate").text()) || strip($("#lblenrolldate1").text());
  adv.officeAddress = strip($("#lblAddress").text());
  adv.district = strip($("#lblPP").text()) || strip($("#lblpp2").text());
  adv.barCouncil = "State Bar Council of Madhya Pradesh";
  adv.state = "Madhya Pradesh";

  const photoSrc = strip($("#imgPhoto").attr("src"));
  if (photoSrc && !photoSrc.toLowerCase().includes("no_photo")) {
    adv.photoUrl = new URL(photoSrc, url).href;
  }
  adv.sources.push({
    name: "State Bar Council of Madhya Pradesh (Intimation)",
    url,
    note: "Official enrolment intimation with photograph",
  });
  return adv;
}

/* ------------------------------------------------------------------ */
/* 2. Bar Council of Uttar Pradesh — full roll details (+ member photo) */
/* ------------------------------------------------------------------ */
function upVariants(raw) {
  const variants = [raw];
  // UP01698/76 style: UP + digits / 2-digit year
  let m = raw.match(/^UP\/?(\d+)\/(\d{4})$/);
  if (m) variants.push(`UP${m[1].padStart(5, "0")}/${m[2].slice(-2)}`, `UP${m[1]}/${m[2].slice(-2)}`);
  m = raw.match(/^UP\/?(\d+)\/(\d{2})$/);
  if (m) variants.push(`UP${m[1]}/${m[2]}`, `UP${m[1].padStart(5, "0")}/${m[2]}`);
  return [...new Set(variants)];
}

function extractAspNetTokens(html) {
  const $ = cheerio.load(html);
  const get = (id) => $(`input[name="${id}"]`).attr("value") || "";
  return {
    viewState: get("__VIEWSTATE"),
    eventValidation: get("__EVENTVALIDATION"),
    viewStateGenerator: get("__VIEWSTATEGENERATOR"),
  };
}

async function lookupUP(raw) {
  if (!/^UP/i.test(raw)) return null;
  const url = "http://upbarcouncil.com/AdvocateOnRoll.aspx/1000";
  const first = await fetchText(url);
  const tokens = extractAspNetTokens(first.text);
  let cookies = (first.res.headers.get("set-cookie") || "").split(/,(?=[^;]+?=)/).map((c) => c.split(";")[0]).join("; ");

  for (const candidate of upVariants(raw)) {
    const body = new URLSearchParams({
      __VIEWSTATE: tokens.viewState,
      __EVENTVALIDATION: tokens.eventValidation,
      __VIEWSTATEGENERATOR: tokens.viewStateGenerator,
      "ctl00$ContentPlaceHolder1$txtEnrollment": candidate,
      "ctl00$ContentPlaceHolder1$btnNew.x": "10",
      "ctl00$ContentPlaceHolder1$btnNew.y": "10",
    });

    const res = await fetch(url, {
      method: "POST",
      body: body.toString(),
      headers: {
        "User-Agent": UA,
        "Content-Type": "application/x-www-form-urlencoded",
        Cookie: cookies,
      },
    });
    const text = await res.text();
    const setCookie = res.headers.get("set-cookie");
    if (setCookie) cookies = setCookie.split(/,(?=[^;]+?=)/).map((c) => c.split(";")[0]).join("; ");

    const $ = cheerio.load(text);
    const name = strip($("#ContentPlaceHolder1_DlAdvocateOnRoll_Label2_0").text());
    if (!name) continue;

    const adv = baseAdvocate(candidate);
    adv.fullName = name;
    adv.enrolmentNumber = strip($("#ContentPlaceHolder1_DlAdvocateOnRoll_Label1_0").text()) || candidate;
    adv.fatherName = strip($("#ContentPlaceHolder1_DlAdvocateOnRoll_Label9_0").text());
    adv.officeAddress = strip($("#ContentPlaceHolder1_DlAdvocateOnRoll_Label5_0").text());
    adv.district = strip($("#ContentPlaceHolder1_DlAdvocateOnRoll_Label6_0").text());
    adv.enrolmentDate = strip($("#ContentPlaceHolder1_DlAdvocateOnRoll_Label3_0").text());
    adv.dateOfBirth = strip($("#ContentPlaceHolder1_DlAdvocateOnRoll_Label4_0").text());
    adv.barCouncil = "Bar Council of Uttar Pradesh";
    adv.state = "Uttar Pradesh";

    // Check the Bar Council members gallery for a matching enrolment AND name
    // (the gallery's enrolment labels can be inconsistent with the roll, so require both)
    const key = adv.enrolmentNumber.replace(/\s/g, "").toUpperCase();
    const nameKey = adv.fullName.replace(/[^A-Z0-9]/gi, "").toUpperCase();
    $("img[id^='DataList1_Image1_']").each((_, img) => {
      const suffix = ($(img).attr("id") || "").split("_").pop();
      const candidateEnrol = strip($(`#DataList1_Label2_${suffix}`).text()).replace(/\s/g, "").toUpperCase();
      const candidateName = strip($(`#DataList1_Label1_${suffix}`).text()).replace(/[^A-Z0-9]/gi, "").toUpperCase();
      if (candidateEnrol === key && candidateName === nameKey) {
        const src = $(img).attr("src");
        if (src) adv.photoUrl = new URL(src, url).href;
      }
    });

    adv.sources.push({
      name: "Bar Council of Uttar Pradesh (Advocate on Roll)",
      url,
      note: adv.photoUrl ? "Official roll with member photograph" : "Official roll (photograph not published for this entry)",
    });
    return adv;
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* 3. eCourtsIndia Bar Card Check — 20L+ advocates (may be WAF-blocked) */
/* ------------------------------------------------------------------ */
const BAR_COUNCIL_NAMES = {
  AP: "Andhra Pradesh", DL: "Delhi", D: "Delhi", MH: "Maharashtra & Goa",
  BOM: "Maharashtra & Goa", KA: "Karnataka", KAR: "Karnataka",
  TN: "Tamil Nadu", UP: "Uttar Pradesh", WB: "West Bengal",
  RJ: "Rajasthan", GJ: "Gujarat", BR: "Bihar", MP: "Madhya Pradesh",
  TS: "Telangana", KE: "Kerala", OR: "Odisha", PB: "Punjab & Haryana",
  HR: "Punjab & Haryana", CH: "Chandigarh", UK: "Uttarakhand",
  CG: "Chhattisgarh", JH: "Jharkhand", AS: "Assam", HP: "Himachal Pradesh",
  JK: "Jammu & Kashmir", GA: "Goa", PY: "Puducherry",
};

async function lookupECourtsIndia(raw) {
  const checkUrl = `https://barcouncils.ecourtsindia.com/check?enrolment=${encodeURIComponent(raw)}`;
  const { text } = await fetchText(checkUrl);
  const $ = cheerio.load(text);
  const listedLink = $("main a[href^='/advocate/']").first();
  const name = strip(listedLink.text());
  if (!name || /claim this profile/i.test(name)) return null;

  const adv = baseAdvocate(raw);
  adv.fullName = name;
  const labelValue = (label) => {
    let val = "";
    $("main dt, main b, main strong, main p").each((_, el) => {
      if (strip($(el).text()).replace(/:$/, "").toLowerCase() === label.toLowerCase()) {
        val = strip($(el).next().text());
      }
    });
    return val;
  };
  const council = labelValue("State Bar Council");
  adv.barCouncil = council || "Bar Council (see source)";
  const prefix = raw.split(/[/0-9]/)[0].toUpperCase();
  adv.state = BAR_COUNCIL_NAMES[prefix] || "";
  adv.enrolmentNumber = labelValue("Number") || raw;
  adv.sources.push({
    name: "Bar Councils by eCourtsIndia (Bar card check)",
    url: checkUrl,
    note: "Compiled from published bar council and court lists",
  });

  // Try to get enrolment year + status from the advocate profile
  const href = listedLink.attr("href");
  if (href) {
    try {
      const profileUrl = new URL(href, "https://barcouncils.ecourtsindia.com").href;
      const profile = await fetchText(profileUrl);
      const $$ = cheerio.load(profile.text);
      const enrolledMatch = $$("main").text().match(/Enrolled\s+(\d{4})/i);
      if (enrolledMatch) adv.enrolmentDate = enrolledMatch[1];
      adv.sources.push({
        name: "eCourtsIndia Advocate Entry",
        url: profileUrl,
        note: "Status and enrolment year",
      });
    } catch { /* optional */ }
  }
  return adv;
}

/* Fetch, validate and cache real photos (Azure Blob can be slow/flaky) */
const photoCache = new Map(); // normalized URL -> { buffer, contentType, time }
const PHOTO_CACHE_TTL = 6 * 60 * 60 * 1000;
const PHOTO_CACHE_MAX = 200;

async function fetchUpstreamImage(url, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": UA },
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const contentType = res.headers.get("content-type") || "";
    if (!contentType.startsWith("image/")) throw new Error(`Not an image (${contentType})`);
    const buffer = Buffer.from(await res.arrayBuffer());
    if (buffer.length < 100) throw new Error("Empty image");
    return { buffer, contentType };
  } finally {
    clearTimeout(timer);
  }
}

async function loadAndCacheImage(url) {
  const parsed = new URL(url);
  const key = parsed.href;
  const hit = photoCache.get(key);
  if (hit && Date.now() - hit.time < PHOTO_CACHE_TTL) return hit;

  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const data = await fetchUpstreamImage(key, attempt === 0 ? 8000 : 14000);
      photoCache.set(key, { ...data, time: Date.now() });
      if (photoCache.size > PHOTO_CACHE_MAX) {
        photoCache.delete(photoCache.keys().next().value);
      }
      return data;
    } catch (err) {
      // Retry only timeouts / network glitches; fail fast on 404 or non-images (PDFs)
      if (err.name !== "AbortError" && !(err instanceof TypeError)) throw err;
      lastErr = err;
    }
  }
  throw lastErr;
}

async function isViewableImage(url) {
  try {
    const parsed = new URL(url);
    if (!ALLOWED_PHOTO_HOSTS.has(parsed.hostname)) return false;
    await loadAndCacheImage(parsed.href);
    return true;
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* 3b. Bar Council of Kerala (official Qourt portal) — photos + details */
/* ------------------------------------------------------------------ */
const KERALA_DIRECTORY_URL = "https://bck-portal.qourt.net/external/lawyerdirectory";
const KERALA_SEARCH_URL = "https://bck-portal.qourt.net/External/SearchLawyerData";

function keralaCore(enrolment) {
  const cleaned = enrolment
    .toUpperCase()
    .replace(/\s+/g, "")
    .replace(/^KL\/?/, "K/")
    .replace(/^KER\/?/, "K/");
  const core = cleaned.replace(/^K\/?/, "");
  const m = core.match(/^([0-9]+[A-Z]?)\/(\d{2}|\d{4})$/);
  if (!m) return null;
  let [, serial, year] = m;
  if (year.length === 2) year = "20" + year;
  if (/^\d+$/.test(serial)) serial = serial.padStart(6, "0");
  return `${serial}/${year}`;
}

async function searchKeralaPortal(term) {
  const body = new URLSearchParams({
    draw: "1",
    start: "0",
    length: "10",
    "search[value]": term,
    "search[regex]": "false",
    "order[0][column]": "1",
    "order[0][dir]": "asc",
    "columns[0][data]": "ProfilePictureFileName",
    "columns[1][data]": "EnrollmentNumber",
    "columns[2][data]": "ContactName",
    "columns[3][data]": "ContactNumber1",
    "columns[4][data]": "BarAssociationName",
  });
  const headers = {
    "User-Agent": UA,
    "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
    "X-Requested-With": "XMLHttpRequest",
    Referer: KERALA_DIRECTORY_URL,
    Origin: "https://bck-portal.qourt.net",
    Accept: "application/json, text/javascript, */*; q=0.01",
  };
  for (let attempt = 0; attempt < 2; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    try {
      const res = await fetch(KERALA_SEARCH_URL, {
        method: "POST",
        body: body.toString(),
        headers,
        signal: controller.signal,
      });
      if (res.status === 405 && attempt === 0) continue; // transient WAF response
      if (!res.ok) throw new Error(`Kerala portal HTTP ${res.status}`);
      const json = await res.json();
      return Array.isArray(json.data) ? json.data : [];
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error("Kerala portal blocked the request");
}

async function lookupKerala(raw) {
  if (!/^(?:KL|KER|K)\/?\d/i.test(raw) && !/^\d{1,6}\/\d{2,4}$/.test(raw)) return null;
  const core = keralaCore(raw);
  if (!core) return null;

  const rows = await searchKeralaPortal(core);
  const match = rows.find((row) => keralaCore(strip(row.EnrollmentNumber)) === core);
  if (!match) return null;

  const adv = baseAdvocate(strip(match.EnrollmentNumber));
  adv.fullName = strip(match.ContactName) ||
    [match.FirstName, match.MiddleName, match.LastName].filter(Boolean).map(strip).join(" ");
  adv.fatherName = strip(match.GurdianName);
  adv.dateOfBirth = match.DOB ? strip(match.DOB) : "";
  adv.gender = strip(match.Gender);
  adv.category = strip(match.Category);
  adv.barCouncil = "Bar Council of Kerala";
  adv.state = "Kerala";
  adv.barAssociation = strip(match.BarAssociationName);
  adv.mobile = strip(match.ContactNumber1);
  adv.email = strip(match.Email1);
  adv.officeAddress = [match.Address1, match.Address2, match.Address1Pincode]
    .map(strip).filter(Boolean).join(", ");
  if (match.EnrollmentDate) {
    const isoDay = String(match.EnrollmentDate).slice(0, 10);
    const d = isoDay.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (d) adv.enrolmentDate = `${d[3]}/${d[2]}/${d[1]}`;
  }
  if (match.RegistrationStatus) adv.status = strip(match.RegistrationStatus);

  const pic = strip(match.ProfilePictureFileName);
  if (pic.startsWith("http") && !pic.toLowerCase().includes("barassociation.jpg")) {
    if (await isViewableImage(pic)) adv.photoUrl = pic;
  }
  adv.sources.push({
    name: "Bar Council of Kerala — Lawyer Directory (Qourt portal)",
    url: `${KERALA_DIRECTORY_URL}?search=${encodeURIComponent(adv.enrolmentNumber)}`,
    note: adv.photoUrl
      ? "Official enrolment record with photograph"
      : "Official enrolment record (photograph not published)",
  });
  return adv;
}

/* ------------------------------------------------------------------ */
/* 4. Pro Bono DOJ — name, gender, DOB, experience, practice area      */
/* ------------------------------------------------------------------ */
const PROBONO_COUNCILS = {
  1: "Andhra Pradesh", 2: "Assam, Nagaland, Mizoram, Arunachal Pradesh, Sikkim",
  3: "Bihar", 4: "Chhattisgarh", 5: "Delhi", 6: "Gujarat",
  7: "Himachal Pradesh", 8: "Jammu & Kashmir", 9: "Jharkhand",
  10: "Karnataka", 11: "Kerala", 12: "Madhya Pradesh",
  13: "Maharashtra & Goa", 14: "Odisha", 15: "Punjab & Haryana",
  16: "Rajasthan", 17: "Tamil Nadu", 18: "Uttar Pradesh",
  19: "Uttarakhand", 20: "West Bengal", 21: "Telangana",
  22: "Manipur", 23: "Meghalaya", 24: "Tripura",
};

async function fetchProbonoDetail(ref, session) {
  const csrf = session.csrf;
  const res = await fetch("https://probono-doj.in/home/get-advocate-detail", {
    method: "POST",
    body: new URLSearchParams({ ref, _csrf: csrf }).toString(),
    headers: {
      "User-Agent": UA,
      "Content-Type": "application/x-www-form-urlencoded",
      Cookie: session.cookie,
      "X-Requested-With": "XMLHttpRequest",
      Referer: "https://probono-doj.in/list-of-advocates.html",
    },
  });
  if (!res.ok) throw new Error(`Probono detail HTTP ${res.status}`);
  const html = await res.text();
  const $ = cheerio.load(html);
  const out = {};
  $("tr").each((_, row) => {
    const key = strip($(row).find("th").text()).toLowerCase();
    const val = strip($(row).find("td").text());
    if (key) out[key] = val;
  });
  return out;
}

async function createProbonoSession() {
  const res = await fetch("https://probono-doj.in/list-of-advocates.html?AdvocateSearch%5Bbar_council%5D=1", {
    headers: { "User-Agent": UA },
  });
  const html = await res.text();
  const $ = cheerio.load(html);
  const csrf = $('meta[name="csrf-token"]').attr("content") || "";
  const cookie = (res.headers.get("set-cookie") || "").split(/,(?=[^;]+?=)/).map((c) => c.split(";")[0]).join("; ");
  return { csrf, cookie };
}

async function enrichFromProbono(adv, maxPages = 12) {
  const councilEntry = Object.entries(PROBONO_COUNCILS).find(([, name]) =>
    adv.state && name.toLowerCase() === adv.state.toLowerCase()
  );
  if (!councilEntry) return adv;
  const [councilId] = councilEntry;
  const session = await createProbonoSession();
  const target = adv.enrolmentNumber.replace(/\s/g, "").toUpperCase();

  for (let page = 1; page <= maxPages; page++) {
    const listUrl = `https://probono-doj.in/list-of-advocates.html?AdvocateSearch%5Bbar_council%5D=${councilId}&page=${page}&per-page=50`;
    const { text } = await fetchText(listUrl, { headers: { Cookie: session.cookie } });
    const $ = cheerio.load(text);
    let foundRef = null;
    $("a.advocate-detail").each((_, el) => {
      const row = $(el).closest("tr");
      const enrol = strip(row.find("td").eq(2).text()).replace(/\s/g, "").toUpperCase();
      if (enrol === target || (enrol.replace(/^0+/, "") === target.replace(/^0+/, "") && enrol.length === target.length)) {
        foundRef = $(el).attr("data-ref");
      }
    });
    if (!foundRef) {
      if ($("tr td").length < 10) break;
      continue;
    }
    const detail = await fetchProbonoDetail(foundRef, session);
    if (detail["gender"]) adv.gender = detail["gender"];
    if (detail["dob"]) adv.dateOfBirth = detail["dob"];
    if (detail["experience"]) adv.practiceArea = `${adv.practiceArea ? adv.practiceArea + " · " : ""}${detail["experience"]}`;
    if (detail["practice area"]) adv.practiceArea = detail["practice area"];
    if (detail["bar council"]) adv.barCouncil = detail["bar council"];
    if (!adv.fullName) adv.fullName = strip($(`a[data-ref='${foundRef}']`).text());
    adv.sources.push({
      name: "Pro Bono Services (Dept. of Justice)",
      url: listUrl,
      note: "Gender, DOB, practice area and experience",
    });
    break;
  }
  return adv;
}

/* ------------------------------------------------------------------ */
/* Unified lookup                                                       */
/* ------------------------------------------------------------------ */
async function lookupAdvocate(rawInput) {
  const raw = normalizeEnrolment(rawInput);
  if (cache.has(raw) && Date.now() - cache.get(raw).time < CACHE_TTL) {
    return { ...cache.get(raw).data, cached: true };
  }

  const attempts = [];
  let result = null;

  // Order sources by likely richness for the detected state
  const strategies = [
    { name: "Bar Council of Kerala", fn: lookupKerala },
    { name: "MP Bar Council", fn: lookupMP },
    { name: "UP Bar Council", fn: lookupUP },
    { name: "eCourtsIndia", fn: lookupECourtsIndia },
  ];

  for (const s of strategies) {
    try {
      const adv = await s.fn(raw);
      if (adv) {
        result = adv;
        attempts.push({ source: s.name, status: "matched" });
        break;
      }
      attempts.push({ source: s.name, status: "not-found" });
    } catch (err) {
      attempts.push({ source: s.name, status: "unavailable", reason: err.message });
    }
  }

  if (result) {
    // Try to enrich with Pro Bono DOJ when the primary source has no photo (non-blocking)
    if (result.state !== "Kerala" && !result.photoUrl) {
      try {
        result = await enrichFromProbono(result, 6);
      } catch { /* optional enrichment */ }
    }
    // Proxy photos through our server to avoid HTTP/mixed-content issues
    if (result.photoUrl) {
      result.photoUrl = `/api/photo?url=${encodeURIComponent(result.photoUrl)}`;
    }
    const payload = { found: true, advocate: result, attempts };
    cache.set(raw, { data: payload, time: Date.now() });
    return payload;
  }

  // Fallback to bundled demo records
  const demo = demoAdvocates.find((a) => normalizeEnrolment(a.enrolmentNumber) === raw);
  if (demo) {
    const payload = { found: true, advocate: { ...demo, sources: [{ name: "Demo dataset", url: "", note: "Sample record" }] }, attempts };
    cache.set(raw, { data: payload, time: Date.now() });
    return payload;
  }

  return { found: false, enrolmentNumber: rawInput, attempts };
}

/* ------------------------------------------------------------------ */
/* Routes                                                               */
/* ------------------------------------------------------------------ */
const ALLOWED_PHOTO_HOSTS = new Set([
  "barcouncilstorage.blob.core.windows.net",
  "bckstorage.blob.core.windows.net",
  "bck-portal.qourt.net",
  "sbcofmp.org.in",
  "upbarcouncil.com",
  "probono-doj.in",
  "barcouncils.ecourtsindia.com",
  "i.pravatar.cc",
  "ui-avatars.com",
]);

app.get("/api/advocates/lookup", async (req, res) => {
  const enrolment = String(req.query.enrolment || "").trim();
  if (!enrolment) return res.status(400).json({ error: "enrolment parameter is required" });
  try {
    const data = await lookupAdvocate(enrolment);
    res.json(data);
  } catch (err) {
    console.error("Lookup error:", err);
    res.status(500).json({ error: "Lookup failed", detail: err.message });
  }
});

/* ------------------------------------------------------------------ */
/* Court Cases Lookup (eCourtsIndia Partner API + Kerala HC DigiCourt) */
/* ------------------------------------------------------------------ */
const ECOURTS_API_BASE = "https://webapi.ecourtsindia.com/api/partner";
const getEcourtsApiKey = () => (process.env.ECOURTSINDIA_API_KEY || "").trim();

const HCK_BASE = "https://hckinfo.keralacourts.in/digicourt";
const HCK_ADVOCATE_SEARCH_URL = `${HCK_BASE}/Casedetailssearch/Advocatesearch`;
const HCK_CAUSELIST_URL = `${HCK_BASE}/Casedetailssearch/viewCauselist`;
const HCK_GET_ADVOCATES_URL = `${HCK_BASE}/index.php/Casedetailssearch/getAdvocates/1`;
const HCK_CASE_BY_ADV_URL = `${HCK_BASE}/index.php/Casedetailssearch/Casebyadv1`;

const casesCache = new Map();
const caseDetailCache = new Map();
const CASES_CACHE_TTL = 10 * 60 * 1000; // 10 minutes
const CASE_DETAIL_CACHE_TTL = 15 * 60 * 1000; // 15 minutes
let hckDatesCache = { dates: [], time: 0 };
const HCK_DATES_TTL = 15 * 60 * 1000;
const MAX_CASES_RETURNED = 200;
const ECOURTS_PAGE_SIZE = 20;

async function fetchEcourtsApi(endpointPath, timeoutMs = 15000) {
  const apiKey = getEcourtsApiKey();
  if (!apiKey) throw new Error("ECOURTSINDIA_API_KEY is not configured");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${ECOURTS_API_BASE}${endpointPath}`, {
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: "application/json",
      },
    });
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      /* non-JSON body */
    }
    if (!res.ok) {
      const msg = json?.error?.message || json?.error || json?.message || `eCourtsIndia HTTP ${res.status}`;
      throw new Error(typeof msg === "string" ? msg : `eCourtsIndia HTTP ${res.status}`);
    }
    return json;
  } finally {
    clearTimeout(timer);
  }
}

function mapEcourtsSearchResult(item) {
  const petitioners = Array.isArray(item.petitioners) ? item.petitioners.filter(Boolean) : [];
  const respondents = Array.isArray(item.respondents) ? item.respondents.filter(Boolean) : [];
  const petitioner = petitioners.join(", ");
  const respondent = respondents.join(", ");
  const parties =
    petitioner && respondent
      ? `${petitioner} Vs ${respondent}`
      : petitioner || respondent || "";
  const caseNo =
    [item.caseType, item.registrationNumber || item.filingNumber]
      .filter(Boolean)
      .join(" ") ||
    item.cnr ||
    item.id ||
    "";
  const judges = Array.isArray(item.judges) ? item.judges.filter(Boolean) : [];

  return {
    cnr: item.cnr || item.id || "",
    itemNo: "",
    courtHall: "",
    courtName: strip(item.courtName || ""),
    caseType: strip(item.caseType || ""),
    caseStatus: strip(item.caseStatus || ""),
    bench: judges.join(" · "),
    list: strip(item.caseStatus || ""),
    caseNo: strip(caseNo),
    filingNumber: strip(item.filingNumber || ""),
    filingDate: strip(item.filingDate || ""),
    registrationNumber: strip(item.registrationNumber || ""),
    registrationDate: strip(item.registrationDate || ""),
    nextHearingDate: strip(item.nextHearingDate || ""),
    lastHearingDate: strip(item.lastHearingDate || ""),
    decisionDate: strip(item.decisionDate || ""),
    caseCategory: strip(item.caseCategory || ""),
    actsAndSections: Array.isArray(item.actsAndSections) ? item.actsAndSections.filter(Boolean) : [],
    judges,
    petitioners,
    respondents,
    petitionerAdvocates: Array.isArray(item.petitionerAdvocates)
      ? item.petitionerAdvocates.filter(Boolean)
      : [],
    respondentAdvocates: Array.isArray(item.respondentAdvocates)
      ? item.respondentAdvocates.filter(Boolean)
      : [],
    parties,
    petitioner,
    respondent,
    date: strip(item.nextHearingDate || item.lastHearingDate || item.decisionDate || item.filingDate || ""),
    hearingCount: typeof item.hearingCount === "number" ? item.hearingCount : 0,
    orderCount: typeof item.orderCount === "number" ? item.orderCount : 0,
    judgmentCount: typeof item.judgmentCount === "number" ? item.judgmentCount : 0,
    hasOrders: Boolean(item.hasOrders),
    hasJudgments: Boolean(item.hasJudgments),
    stateCode: strip(item.stateCode || ""),
    source: "eCourtsIndia Partner API",
  };
}

const STATE_TO_CODE = {
  "andhra pradesh": "AP",
  "arunachal pradesh": "AR",
  assam: "AS",
  bihar: "BR",
  chandigarh: "CH",
  chhattisgarh: "CG",
  delhi: "DL",
  goa: "GA",
  gujarat: "GJ",
  haryana: "HR",
  "himachal pradesh": "HP",
  "jammu & kashmir": "JK",
  "jammu and kashmir": "JK",
  jharkhand: "JH",
  karnataka: "KA",
  kerala: "KL",
  "madhya pradesh": "MP",
  maharashtra: "MH",
  "maharashtra & goa": "MH",
  manipur: "MN",
  meghalaya: "ML",
  mizoram: "MZ",
  nagaland: "NL",
  odisha: "OR",
  puducherry: "PY",
  punjab: "PB",
  "punjab & haryana": "PB",
  rajasthan: "RJ",
  sikkim: "SK",
  "tamil nadu": "TN",
  telangana: "TS",
  tripura: "TR",
  "uttar pradesh": "UP",
  uttarakhand: "UK",
  "west bengal": "WB",
};

function getStateCode(state, enrolment) {
  const s = strip(state || "").toLowerCase();
  if (STATE_TO_CODE[s]) return STATE_TO_CODE[s];
  const raw = normalizeEnrolment(enrolment || "");
  if (/^(?:KL|KER|K)\/?\d/i.test(raw)) return "KL";
  if (/^MP\/?\d/i.test(raw)) return "MP";
  if (/^UP\/?\d/i.test(raw)) return "UP";
  if (/^(?:DL|D)\/?\d/i.test(raw)) return "DL";
  return "";
}

function getEnrolmentSearchVariants(enrolment) {
  const raw = normalizeEnrolment(enrolment || "");
  if (!raw) return [];
  const variants = new Set([raw]);

  // Kerala: K/000472/2019 <-> K/472/2019
  const kl = raw.match(/^(?:KL|KER|K)\/?0*(\d+[A-Z]?)\/(\d{2}|\d{4})$/);
  if (kl) {
    const num = kl[1];
    const yr = kl[2].length === 2 ? `20${kl[2]}` : kl[2];
    variants.add(`K/${num}/${yr}`);
    if (/^\d+$/.test(num)) variants.add(`K/${num.padStart(6, "0")}/${yr}`);
  }

  // MP: MP/1/2011 <-> MP/0001/2011
  const mp = raw.match(/^MP\/?0*(\d+)\/(\d{2}|\d{4})$/);
  if (mp) {
    const num = mp[1];
    const yr = mp[2].length === 2 ? `20${mp[2]}` : mp[2];
    variants.add(`MP/${num}/${yr}`);
    variants.add(`MP/${num.padStart(4, "0")}/${yr}`);
  }

  // UP: UP01698/76 <-> UP/01698/76 <-> UP/1698/1976
  const up = raw.match(/^UP\/?0*(\d+)\/(\d{2}|\d{4})$/);
  if (up) {
    const num = up[1];
    const yr2 = up[2].slice(-2);
    const yr4 = up[2].length === 4 ? up[2] : parseInt(yr2, 10) > 40 ? `19${yr2}` : `20${yr2}`;
    variants.add(`UP${num.padStart(5, "0")}/${yr2}`);
    variants.add(`UP/${num}/${yr4}`);
    variants.add(`UP/${num}/${yr2}`);
  }

  return [...variants];
}

function normalizeExactAdvocateName(name) {
  return strip(name || "")
    .replace(/\([^)]*\)/g, " ")          // remove (CAVEATOR), (K/472/2019), etc.
    .replace(/\s*[-–]\s*\d+\s*$/g, "")   // remove AOR trailing code like "- 3476"
    .replace(/^(?:adv(?:ocate)?|shri|smt|mr|mrs|ms|dr)\.?\s+/i, "")
    .replace(/[^A-Z0-9]+/gi, " ")
    .trim()
    .toUpperCase();
}

function caseHasExactPartyName(item, targetNameNorm) {
  if (!targetNameNorm) return false;
  const allParties = [
    ...(Array.isArray(item.petitioners) ? item.petitioners : []),
    ...(Array.isArray(item.respondents) ? item.respondents : []),
  ];
  return allParties.some((p) => {
    const norm = normalizeExactAdvocateName(p);
    return norm === targetNameNorm || norm.includes(targetNameNorm);
  });
}

const STATE_TO_HC_CODE = {
  KL: "KLHC01",
};

function caseHasExactAdvocateName(item, targetNameNorm) {
  if (!targetNameNorm) return false;
  const allAdvs = [
    ...(Array.isArray(item.petitionerAdvocates) ? item.petitionerAdvocates : []),
    ...(Array.isArray(item.respondentAdvocates) ? item.respondentAdvocates : []),
  ];
  return allAdvs.some((a) => normalizeExactAdvocateName(a) === targetNameNorm);
}

function extractEnrolmentYear(enrolmentDate, enrolmentNumber) {
  const d = strip(enrolmentDate || "");
  if (d) {
    const iso = d.match(/^(\d{4})[-/]/);
    if (iso) return parseInt(iso[1], 10);
    const dmy = d.match(/[-/](\d{4})\b/);
    if (dmy) return parseInt(dmy[1], 10);
    const yOnly = d.match(/\b((?:19|20)\d{2})\b/);
    if (yOnly) return parseInt(yOnly[1], 10);
  }
  const e = normalizeEnrolment(enrolmentNumber || "");
  const m4 = e.match(/\/((?:19|20)\d{2})$/);
  if (m4) return parseInt(m4[1], 10);
  const m2 = e.match(/\/(\d{2})$/);
  if (m2) {
    const yr = parseInt(m2[1], 10);
    const cur2 = new Date().getFullYear() % 100;
    return yr <= cur2 ? 2000 + yr : 1900 + yr;
  }
  return null;
}

function extractCaseFilingYear(item) {
  const raw = strip(item.filingDate || item.registrationDate || "");
  const iso = raw.match(/^(\d{4})/);
  if (iso) return parseInt(iso[1], 10);
  const cn = strip(item.caseNo || "").match(/\/((?:19|20)\d{2})\b/);
  if (cn) return parseInt(cn[1], 10);
  return null;
}

async function lookupEcourtsCases({ enrolment, name, state, status, page, enrolmentDate, includePreEnrolment }) {
  const cleanName = cleanAdvocateNameForSearch(name);
  const targetNameNorm = normalizeExactAdvocateName(cleanName);
  const stateCode = getStateCode(state, enrolment);
  const enrolVariants = getEnrolmentSearchVariants(enrolment);
  const enrolmentYear = extractEnrolmentYear(enrolmentDate, enrolment);
  const cleanStatus = strip(status || "ALL").toUpperCase();
  const pageNum = Math.max(1, parseInt(String(page || "1"), 10) || 1);

  if (!cleanName && enrolVariants.length === 0) {
    throw new Error("Advocate name or enrolment number is required");
  }

  const byCnr = new Map();

  // 1. Exact quoted enrolment number queries (highest confidence — matches co-counsel/orders too)
  if (enrolVariants.length > 0) {
    const enrolPromises = enrolVariants.slice(0, 3).map(async (variant) => {
      const p = new URLSearchParams({
        query: `"${variant}"`,
        pageSize: "50",
      });
      if (stateCode) p.set("stateCodes", stateCode);
      try {
        const json = await fetchEcourtsApi(`/search?${p.toString()}`);
        const rows = Array.isArray(json?.data?.results) ? json.data.results : [];
        return { variant, rows };
      } catch {
        return { variant, rows: [] };
      }
    });
    const enrolResults = await Promise.all(enrolPromises);
    for (const { variant, rows } of enrolResults) {
      for (const item of rows) {
        const cnr = item.cnr || item.id;
        if (!cnr || byCnr.has(cnr)) continue;
        byCnr.set(cnr, {
          ...mapEcourtsSearchResult(item),
          matchType: "enrolment",
          matchedValue: variant,
        });
      }
    }
  }

  // 2. Exact quoted advocate name query scoped to state, STRICTLY post-filtered
  if (cleanName && targetNameNorm) {
    const p = new URLSearchParams({
      advocates: `"${cleanName}"`,
      pageSize: "50",
    });
    if (stateCode) p.set("stateCodes", stateCode);
    try {
      const json = await fetchEcourtsApi(`/search?${p.toString()}`);
      const rows = Array.isArray(json?.data?.results) ? json.data.results : [];
      for (const item of rows) {
        const cnr = item.cnr || item.id;
        if (!cnr || byCnr.has(cnr)) continue;
        // Reject partial matches, different middle initials, or combined names
        if (!caseHasExactAdvocateName(item, targetNameNorm)) continue;
        byCnr.set(cnr, {
          ...mapEcourtsSearchResult(item),
          matchType: "name",
          matchedValue: cleanName,
        });
      }
    } catch (err) {
      // If we already found enrolment-verified cases, keep them instead of failing completely
      if (byCnr.size === 0) throw err;
    }
  }

  // 3. High Court co-counsel / order-text search:
  // On High Court portals (e.g. Kerala HC), eCourtsIndia only indexes the lead filing counsel
  // inside petitionerAdvocates/respondentAdvocates. Co-counsel / junior advocates appear inside
  // the order text ("BY ADVS. <Lead> <Co-counsel> ..."), often without enrolment number.
  const hcCode = STATE_TO_HC_CODE[stateCode];
  if (hcCode && cleanName && targetNameNorm && targetNameNorm.split(" ").length >= 2) {
    const p = new URLSearchParams({
      query: `"${cleanName}" AND "BY ADVS"`,
      courtCodes: hcCode,
      pageSize: "100",
    });
    try {
      const json = await fetchEcourtsApi(`/search?${p.toString()}`);
      const rows = Array.isArray(json?.data?.results) ? json.data.results : [];
      for (const item of rows) {
        const cnr = item.cnr || item.id;
        if (!cnr || byCnr.has(cnr)) continue;
        // Exclude cases where the advocate name appears as a litigant/party
        if (caseHasExactPartyName(item, targetNameNorm)) continue;
        byCnr.set(cnr, {
          ...mapEcourtsSearchResult(item),
          matchType: "cocounsel",
          matchedValue: cleanName,
        });
      }
    } catch {
      /* non-blocking: keep matches from layers 1 & 2 */
    }
  }

  // Sort: enrolment-verified first, then exact lead-counsel name, then co-counsel order text, newest first
  const matchRank = { enrolment: 0, name: 1, cocounsel: 2 };
  const sortedAll = [...byCnr.values()].sort((a, b) => {
    const ra = matchRank[a.matchType] ?? 3;
    const rb = matchRank[b.matchType] ?? 3;
    if (ra !== rb) return ra - rb;
    return (b.filingDate || b.date || "").localeCompare(a.filingDate || a.date || "");
  });

  // Hide name-only & co-counsel matches filed BEFORE the advocate's enrolment year by default
  // (enrolment-verified matches are always kept because the exact bar number confirms identity)
  let hiddenPreEnrolmentCount = 0;
  const allMatched = sortedAll.filter((c) => {
    if (c.matchType === "enrolment" || !enrolmentYear) return true;
    const filingYear = extractCaseFilingYear(c);
    if (filingYear && filingYear < enrolmentYear) {
      hiddenPreEnrolmentCount += 1;
      return Boolean(includePreEnrolment);
    }
    return true;
  });

  // Compute exact status counts across verified matches
  const statusCounts = {};
  for (const c of allMatched) {
    const st = c.caseStatus || "UNKNOWN";
    statusCounts[st] = (statusCounts[st] || 0) + 1;
  }

  const filtered =
    cleanStatus && cleanStatus !== "ALL"
      ? allMatched.filter((c) => (c.caseStatus || "UNKNOWN").toUpperCase() === cleanStatus)
      : allMatched;

  const totalCount = filtered.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / ECOURTS_PAGE_SIZE));
  const safePage = Math.min(pageNum, totalPages);
  const start = (safePage - 1) * ECOURTS_PAGE_SIZE;
  const pageItems = filtered.slice(start, start + ECOURTS_PAGE_SIZE);

  return {
    ok: true,
    provider: "ecourtsindia",
    ecourtsAvailable: true,
    keralaCauselistAvailable: isKeralaEnrolmentOrState(enrolment, state),
    enrolmentNumber: enrolment,
    advocateName: name,
    court: stateCode
      ? `${state || stateCode} Courts & High Court (eCourtsIndia)`
      : "Indian Courts & High Courts (eCourtsIndia)",
    matchedAdvocate: null,
    selectedDate: "",
    availableDates: [],
    cases: pageItems,
    totalCount,
    page: safePage,
    pageSize: ECOURTS_PAGE_SIZE,
    totalPages,
    hasNextPage: safePage < totalPages,
    hasPreviousPage: safePage > 1,
    activeStatus: cleanStatus || "ALL",
    statusCounts,
    enrolmentYear: enrolmentYear || undefined,
    hiddenPreEnrolmentCount,
    truncated: false,
    message:
      totalCount === 0
        ? `No exact matches found for ${cleanName || enrolment}${enrolment ? ` (${enrolment})` : ""}${stateCode ? ` in ${state || stateCode}` : ""} on eCourtsIndia.`
        : "",
    officialLinks: buildOfficialCourtLinks(enrolment, state),
  };
}

async function lookupCaseDetailByCnr(cnr) {
  const cleanCnr = strip(cnr).toUpperCase();
  if (!/^[A-Z0-9-]{6,40}$/.test(cleanCnr)) {
    const err = new Error("Invalid CNR number");
    err.status = 400;
    throw err;
  }
  const hit = caseDetailCache.get(cleanCnr);
  if (hit && Date.now() - hit.time < CASE_DETAIL_CACHE_TTL) {
    return { ...hit.data, cached: true };
  }
  const json = await fetchEcourtsApi(`/case/${encodeURIComponent(cleanCnr)}`);
  const d = json?.data || {};
  const c = d.courtCaseData || {};
  const rawFiles = Array.isArray(d.files?.files) ? d.files.files : [];
  const files = rawFiles.map((f) => ({
    title: strip(f.title || f.fileName || f.name || "Order / Judgment"),
    url: strip(f.url || f.downloadUrl || f.fileUrl || ""),
    date: strip(f.date || f.orderDate || ""),
    type: strip(f.type || f.documentType || ""),
  })).filter((f) => f.url || f.title);

  const rawHearings = Array.isArray(c.historyOfCaseHearings) ? c.historyOfCaseHearings : [];
  const hearings = rawHearings.map((h) => ({
    judge: strip(h.judge || ""),
    businessOnDate: strip(h.businessOnDate || ""),
    hearingDate: strip(h.hearingDate || ""),
    purposeOfListing: strip(h.purposeOfListing || ""),
  }));

  const summary =
    typeof d.caseAiAnalysis?.summary === "string"
      ? strip(d.caseAiAnalysis.summary)
      : typeof d.descriptions?.summary === "string"
      ? strip(d.descriptions.summary)
      : "";

  const payload = {
    ok: true,
    detail: {
      cnr: c.cnr || cleanCnr,
      caseNumber: strip(c.caseNumber || c.registrationNumber || ""),
      caseType: strip(c.caseType || ""),
      caseTypeSub: strip(c.caseTypeSub || ""),
      caseStatus: strip(c.caseStatus || ""),
      disposalType: strip(c.disposalType || c.disposalTypeRaw || ""),
      courtName: strip(c.courtName || ""),
      district: strip(c.district || ""),
      state: strip(c.state || ""),
      filingNumber: strip(c.filingNumber || ""),
      filingDate: strip(c.filingDate || ""),
      registrationNumber: strip(c.registrationNumber || ""),
      registrationDate: strip(c.registrationDate || ""),
      firstHearingDate: strip(c.firstHearingDate || ""),
      lastHearingDate: strip(c.lastHearingDate || ""),
      nextHearingDate: strip(c.nextHearingDate || ""),
      decisionDate: strip(c.decisionDate || ""),
      purpose: strip(c.purpose || ""),
      judges: Array.isArray(c.judges) ? c.judges.filter(Boolean) : [],
      petitioners: Array.isArray(c.petitioners) ? c.petitioners.filter(Boolean) : [],
      petitionerAdvocates: Array.isArray(c.petitionerAdvocates) ? c.petitionerAdvocates.filter(Boolean) : [],
      respondents: Array.isArray(c.respondents) ? c.respondents.filter(Boolean) : [],
      respondentAdvocates: Array.isArray(c.respondentAdvocates) ? c.respondentAdvocates.filter(Boolean) : [],
      hearingCount: typeof c.hearingCount === "number" ? c.hearingCount : hearings.length,
      caseDurationDays: typeof c.caseDurationDays === "number" ? c.caseDurationDays : undefined,
      hearings,
      files,
      summary,
    },
  };
  caseDetailCache.set(cleanCnr, { data: payload, time: Date.now() });
  return payload;
}

function isKeralaEnrolmentOrState(enrolment, state) {
  if ((state || "").toLowerCase().includes("kerala")) return true;
  return /^(?:KL|KER|K)\/?\d/i.test(normalizeEnrolment(enrolment || ""));
}

function buildOfficialCourtLinks(enrolment, state) {
  const links = [];
  const raw = (enrolment || "").trim();
  const s = (state || "").toLowerCase();

  if (isKeralaEnrolmentOrState(raw, state)) {
    links.push(
      {
        name: "High Court of Kerala — Case Status (Advocate Name)",
        url: `${HCK_BASE}/Casedetailssearch/Statusadvname`,
        note: "Full pending & disposed history (CAPTCHA required on court site)",
      },
      {
        name: "High Court of Kerala — Advocate-Wise Cause List",
        url: HCK_ADVOCATE_SEARCH_URL,
        note: "Official daily cause list lookup",
      },
      {
        name: "High Court of Kerala — Daily Cause Lists",
        url: HCK_CAUSELIST_URL,
        note: "All bench cause lists by date",
      }
    );
  }
  if (s.includes("madhya pradesh") || /^MP/i.test(normalizeEnrolment(raw))) {
    links.push({
      name: "High Court of Madhya Pradesh — Case Status",
      url: "https://mphc.gov.in/case-status",
      note: "Search by advocate name or enrolment (CAPTCHA required on court site)",
    });
  }
  if (s.includes("uttar pradesh") || /^UP/i.test(normalizeEnrolment(raw))) {
    links.push({
      name: "Allahabad High Court — Case Status",
      url: "https://www.allahabadhighcourt.in/apps/status_ccms/",
      note: "Search by advocate roll number (CAPTCHA required on court site)",
    });
  }
  if (s.includes("delhi") || /^(?:D|DL)\//i.test(normalizeEnrolment(raw))) {
    links.push({
      name: "High Court of Delhi — Case Status",
      url: "https://delhihighcourt.nic.in/web/case-status/case-status",
      note: "Search by advocate name (CAPTCHA required on court site)",
    });
  }

  links.push(
    {
      name: "eCourts High Courts Services",
      url: "https://hcservices.ecourts.gov.in/hcservices/main.php",
      note: "All High Courts in India — Advocate Name / Bar Code search (CAPTCHA required)",
    },
    {
      name: "eCourts District Courts Services",
      url: "https://services.ecourts.gov.in/ecourtindia_v6/",
      note: "District & Subordinate Courts across India (CAPTCHA required)",
    }
  );
  if (raw) {
    links.push({
      name: "eCourtsIndia Bar Card Check",
      url: `https://barcouncils.ecourtsindia.com/check?enrolment=${encodeURIComponent(raw)}`,
      note: "Third-party compiled bar council & court listing check",
    });
  }
  return links;
}

async function fetchHckPost(url, bodyObj, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: "POST",
      signal: controller.signal,
      headers: {
        "User-Agent": UA,
        "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
        "X-Requested-With": "XMLHttpRequest",
        Origin: "https://hckinfo.keralacourts.in",
        Referer: HCK_ADVOCATE_SEARCH_URL,
      },
      body: new URLSearchParams(bodyObj).toString(),
    });
    if (!res.ok) throw new Error(`Kerala High Court HTTP ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

async function getHckCauselistDates() {
  if (hckDatesCache.dates.length && Date.now() - hckDatesCache.time < HCK_DATES_TTL) {
    return hckDatesCache.dates;
  }
  try {
    const { text } = await fetchText(HCK_CAUSELIST_URL, { timeout: 12000 });
    const dates = [...new Set([...text.matchAll(/\b(20\d{2}-\d{2}-\d{2})\b/g)].map((m) => m[1]))]
      .sort()
      .reverse();
    if (dates.length > 0) {
      hckDatesCache = { dates, time: Date.now() };
      return dates;
    }
  } catch { /* fallback below */ }
  const today = new Date().toISOString().slice(0, 10);
  return [today];
}

function cleanAdvocateNameForSearch(name) {
  return strip(name || "")
    .replace(/^(?:Shri|Smt\.?|Ms\.?|Mr\.?|Mrs\.?|Adv\.?|Dr\.?)\s+/i, "")
    .replace(/\([^)]*\)/g, "")
    .trim();
}

function normalizeNameKey(name) {
  return cleanAdvocateNameForSearch(name).replace(/[^A-Z0-9]/gi, "").toUpperCase();
}

function extractHckEnrolment(item) {
  if (item.sublabel) return strip(item.sublabel);
  const m = String(item.label || "").match(/\(([^)]+)\)\s*$/);
  return m ? strip(m[1]) : "";
}

async function findHckAdvocate(enrolment, name) {
  const core = keralaCore(enrolment || "");
  const queries = [];
  if (core) {
    queries.push(`K/${core}`);
    queries.push(core);
  }
  const cleanName = cleanAdvocateNameForSearch(name);
  if (cleanName.length >= 3) {
    queries.push(cleanName);
    const words = cleanName.split(/\s+/).filter((w) => w.length >= 4);
    if (words.length > 1) {
      queries.push(words[0]);
      queries.push(words[words.length - 1]);
    }
  }

  const uniqueQueries = [...new Set(queries.filter((q) => q && q.length >= 3))];
  const targetNameKey = normalizeNameKey(name);
  let hadError = false;

  for (const q of uniqueQueries) {
    let rawJson;
    try {
      rawJson = await fetchHckPost(HCK_GET_ADVOCATES_URL, { search: q }, 12000);
    } catch {
      hadError = true;
      continue;
    }
    if (!rawJson || rawJson.trim() === "null") continue;
    let items;
    try {
      items = JSON.parse(rawJson);
    } catch {
      continue;
    }
    if (!Array.isArray(items) || items.length === 0) continue;

    // 1. Exact enrolment number match (highest confidence)
    if (core) {
      const exact = items.find((item) => {
        const enrol = extractHckEnrolment(item);
        return enrol && keralaCore(enrol) === core;
      });
      if (exact) {
        return {
          match: {
            code: String(exact.keyval),
            label: strip(exact.label),
            enrolment: extractHckEnrolment(exact) || enrolment,
          },
          hadError: false,
        };
      }
    }

    // 2. Exact name match fallback only when searching by name and single match
    if (targetNameKey && !core) {
      const matches = items.filter((item) => {
        const labelName = String(item.label || "").replace(/\([^)]*\)/g, "");
        return normalizeNameKey(labelName) === targetNameKey;
      });
      if (matches.length === 1) {
        return {
          match: {
            code: String(matches[0].keyval),
            label: strip(matches[0].label),
            enrolment: extractHckEnrolment(matches[0]) || enrolment,
          },
          hadError: false,
        };
      }
    }
  }
  return { match: null, hadError };
}

function parseHckCasesHtml(html, date) {
  if (!html || /no cases!/i.test(html) || !/<table/i.test(html)) return [];
  const $ = cheerio.load(html);
  const cases = [];
  $("tbody tr").each((_, row) => {
    const cells = $(row).find("td");
    if (cells.length < 6) return;
    const itemNo = strip(cells.eq(0).text()).replace(/(\d)(\()/g, "$1 $2");
    const courtHall = strip(cells.eq(1).text());
    const bench = strip(cells.eq(2).text()).replace(/^\d+\s*-\s*/, "");
    const list = strip(cells.eq(3).text());
    const caseNo = strip(cells.eq(4).text()).replace(/\s*\/\s*/, "/");
    const partiesRaw = cells.eq(5).html() || "";
    const parts = partiesRaw
      .split(/<br\s*\/?>/i)
      .map((part) => strip(cheerio.load(part).text()))
      .filter(Boolean);
    const vsIdx = parts.findIndex((p) => /^vs\.?$/i.test(p));
    const petitioner = vsIdx >= 0 ? parts.slice(0, vsIdx).join(" ") : parts[0] || "";
    const respondent = vsIdx >= 0 ? parts.slice(vsIdx + 1).join(" ") : "";
    const parties = parts.join(" ");
    if (!caseNo) return;
    cases.push({
      itemNo,
      courtHall,
      bench,
      list,
      caseNo,
      parties,
      petitioner,
      respondent,
      date,
      source: "High Court of Kerala (DigiCourt Cause List)",
    });
  });
  return cases;
}

async function fetchHckCasesForDate(matchedAdv, date) {
  const html = await fetchHckPost(
    HCK_CASE_BY_ADV_URL,
    {
      advocate_name: Buffer.from(encodeURIComponent(matchedAdv.label)).toString("base64"),
      from_date: date,
      adv_cd: String(matchedAdv.code),
    },
    18000
  );
  return parseHckCasesHtml(html, date);
}

async function lookupAdvocateCases({ enrolment, name, state, date, source, status, page, enrolmentDate, includePreEnrolment }) {
  const cleanEnrol = strip(enrolment);
  const cleanName = strip(name);
  const cleanDate = /^\d{4}-\d{2}-\d{2}$/.test(date || "") ? date : "";
  const cleanSource = strip(source || "").toLowerCase();
  const cleanStatus = strip(status || "ALL").toUpperCase();
  const cleanPage = Math.max(1, parseInt(String(page || "1"), 10) || 1);
  const cleanEnrolDate = strip(enrolmentDate || "");
  const showPre = Boolean(includePreEnrolment);
  const hasEcourts = Boolean(getEcourtsApiKey());
  const keralaAvail = isKeralaEnrolmentOrState(cleanEnrol, state);

  const cacheKey = `${cleanSource || "auto"}|${normalizeEnrolment(cleanEnrol)}|${cleanName.toUpperCase()}|${cleanDate}|${cleanStatus}|${cleanPage}|${cleanEnrolDate}|${showPre ? "1" : "0"}|${hasEcourts ? "1" : "0"}`;
  const hit = casesCache.get(cacheKey);
  if (hit && Date.now() - hit.time < CASES_CACHE_TTL) {
    return { ...hit.data, cached: true };
  }

  const officialLinks = buildOfficialCourtLinks(cleanEnrol, state);
  let ecourtsError = "";

  // 1. Primary: eCourtsIndia Partner API (all Indian courts, pending + disposed)
  if (hasEcourts && cleanName && cleanSource !== "causelist") {
    try {
      const payload = await lookupEcourtsCases({
        enrolment: cleanEnrol,
        name: cleanName,
        state,
        status: cleanStatus,
        page: cleanPage,
        enrolmentDate: cleanEnrolDate,
        includePreEnrolment: showPre,
      });
      casesCache.set(cacheKey, { data: payload, time: Date.now() });
      return payload;
    } catch (err) {
      ecourtsError = err.message;
      console.warn("eCourtsIndia cases lookup failed, falling back:", err.message);
      if (cleanSource === "ecourts") {
        throw err;
      }
    }
  }

  // 2. Fallback (or explicitly selected): High Court of Kerala DigiCourt cause list (no CAPTCHA)
  if (!keralaAvail) {
    const payload = {
      ok: true,
      provider: "none",
      ecourtsAvailable: hasEcourts,
      keralaCauselistAvailable: false,
      enrolmentNumber: cleanEnrol,
      advocateName: cleanName,
      court: state ? `${state} Courts / eCourts` : "Indian Courts / eCourts",
      matchedAdvocate: null,
      selectedDate: cleanDate,
      availableDates: [],
      cases: [],
      totalCount: 0,
      truncated: false,
      message: ecourtsError
        ? `eCourtsIndia lookup failed (${ecourtsError}). Use the official court links below to check cases directly.`
        : "Set ECOURTSINDIA_API_KEY in your environment to enable live all-India case lookup. You can also search directly on the official court portals below.",
      officialLinks,
    };
    if (!ecourtsError) {
      casesCache.set(cacheKey, { data: payload, time: Date.now() });
    }
    return payload;
  }

  const [availableDates, { match: matchedAdv, hadError }] = await Promise.all([
    getHckCauselistDates(),
    findHckAdvocate(cleanEnrol, cleanName),
  ]);

  if (!matchedAdv) {
    const payload = {
      ok: true,
      provider: "kerala-hc-causelist",
      ecourtsAvailable: hasEcourts,
      keralaCauselistAvailable: true,
      enrolmentNumber: cleanEnrol,
      advocateName: cleanName,
      court: "High Court of Kerala",
      matchedAdvocate: null,
      selectedDate: cleanDate || availableDates[0] || "",
      availableDates,
      cases: [],
      totalCount: 0,
      truncated: false,
      message: hadError
        ? "The High Court of Kerala portal timed out or was temporarily unreachable. Please try again in a moment, or use the official links below."
        : "No matching advocate code was found in the High Court of Kerala DigiCourt registry for this enrolment number. The advocate may practice primarily in District Courts or another court — use the official links below to search directly.",
      officialLinks,
    };
    if (!hadError && !ecourtsError) {
      casesCache.set(cacheKey, { data: payload, time: Date.now() });
    }
    return payload;
  }

  let selectedDate = cleanDate || availableDates[0] || new Date().toISOString().slice(0, 10);
  let cases = [];
  let message = "";

  if (cleanDate) {
    cases = await fetchHckCasesForDate(matchedAdv, cleanDate);
    if (cases.length === 0) {
      message = `No cases listed for ${matchedAdv.label} on ${cleanDate}. Try another cause list date or open the full case history portal below.`;
    }
  } else {
    // Check published cause list dates until we find one with cases (up to 3 dates)
    const datesToCheck = availableDates.slice(0, 3);
    for (const d of datesToCheck) {
      const list = await fetchHckCasesForDate(matchedAdv, d);
      if (list.length > 0) {
        selectedDate = d;
        cases = list;
        break;
      }
    }
    if (cases.length === 0) {
      message = `No cases listed on the latest published cause list dates (${datesToCheck.join(", ")}). Choose another date above or use the High Court Case Status link below for pending & disposed history.`;
    }
  }

  const totalCount = cases.length;
  const truncated = totalCount > MAX_CASES_RETURNED;
  const payload = {
    ok: true,
    provider: "kerala-hc-causelist",
    ecourtsAvailable: hasEcourts,
    keralaCauselistAvailable: true,
    enrolmentNumber: cleanEnrol,
    advocateName: cleanName,
    court: "High Court of Kerala",
    matchedAdvocate: matchedAdv,
    selectedDate,
    availableDates,
    cases: truncated ? cases.slice(0, MAX_CASES_RETURNED) : cases,
    totalCount,
    truncated,
    message: ecourtsError ? `Showing Kerala HC cause list (eCourtsIndia unavailable: ${ecourtsError}). ${message}` : message,
    officialLinks,
  };
  if (!ecourtsError) {
    casesCache.set(cacheKey, { data: payload, time: Date.now() });
  }
  return payload;
}

app.get("/api/advocates/cases", async (req, res) => {
  const enrolment = String(req.query.enrolment || "").trim();
  const name = String(req.query.name || "").trim();
  const state = String(req.query.state || "").trim();
  const date = String(req.query.date || "").trim();
  const source = String(req.query.source || "").trim();
  const status = String(req.query.status || "").trim();
  const page = String(req.query.page || "1").trim();
  const enrolmentDate = String(req.query.enrolmentDate || "").trim();
  const includePreEnrolment = req.query.includePreEnrolment === "1" || req.query.includePreEnrolment === "true";
  if (!enrolment && !name) {
    return res.status(400).json({ error: "enrolment or name parameter is required" });
  }
  try {
    const data = await lookupAdvocateCases({
      enrolment,
      name,
      state,
      date,
      source,
      status,
      page,
      enrolmentDate,
      includePreEnrolment,
    });
    res.json(data);
  } catch (err) {
    console.error("Cases lookup error:", err);
    res.status(500).json({
      ok: false,
      error: "Could not fetch cases from court portal",
      detail: err.message,
      officialLinks: buildOfficialCourtLinks(enrolment, state),
    });
  }
});

app.get("/api/cases/:cnr", async (req, res) => {
  try {
    const data = await lookupCaseDetailByCnr(req.params.cnr);
    res.json(data);
  } catch (err) {
    const code = err.status || (err.message.includes("not configured") ? 503 : 500);
    console.error("Case detail error:", err);
    res.status(code).json({
      ok: false,
      error: err.message || "Could not load case details",
    });
  }
});

app.get("/api/photo", async (req, res) => {
  try {
    const target = new URL(String(req.query.url || ""));
    if (!ALLOWED_PHOTO_HOSTS.has(target.hostname)) {
      return res.status(403).end("Host not allowed");
    }
    const { buffer, contentType } = await loadAndCacheImage(target.href);
    res.set("Content-Type", contentType);
    res.set("Cache-Control", "public, max-age=86400");
    res.send(buffer);
  } catch {
    res.status(404).end("Photo unavailable");
  }
});

app.get("/api/health", (_, res) => res.json({ ok: true, service: "advocate-registry-api" }));

const isVercel = Boolean(process.env.VERCEL);
const distDir = path.join(__dirname, "..", "dist");
if (!isVercel && fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get(/^(?!\/api\/).*/, (_, res) => res.sendFile(path.join(distDir, "index.html")));
}

const isDirectRun =
  !isVercel &&
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  app.listen(PORT, () => {
    console.log(`Advocate lookup API running at http://localhost:${PORT}`);
  });
}

export default app;

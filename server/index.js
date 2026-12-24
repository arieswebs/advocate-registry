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

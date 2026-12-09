// Aicus service worker: 오류 정보 보내기 동의 저장 + 동의한 경우에만 오류 보고 전송
// 동의는 확장 안 IndexedDB에만 저장 (사이트 페이지 스크립트가 읽거나 바꿀 수 없음, 새 권한 불필요)
// 값: 'granted'(보내기 허용) / 'declined'(안 함) / 없음(아직 묻지 않음)
// 보고: 사이트, 고장 종류, 버전, 개수 구간, 구조 이름(후보·힌트)만. 대화 내용 없음
// 같은 브라우저에서 같은 사이트·종류·버전은 하루(UTC) 1번만 보냄

const DB_NAME = 'aicus';
const STORE = 'settings';
const CONSENT_KEY = 'reportConsent';
const CONSENT_VALUES = ['granted', 'declined'];

// 보고 받는 곳 (고정 주소, Cloudflare Worker → 개발자 메일)
const REPORT_URL = 'https://aicus-report.aicus-report-worker.workers.dev/';
const REPORT_MAX_BYTES = 4000; // Worker 제한 4096보다 조금 작게
const REPORT_SITES = ['claude', 'chatgpt', 'gemini'];
const REPORT_KINDS = ['selector', 'extract'];
const BUCKETS = ['0', '1', '2+'];
const COUNT_FIELDS = ['raw', 'visible', 'valid', 'turns', 'answers'];
const SELECTOR_VERSION_RE = /^\d{4}\.\d{1,2}\.\d{1,2}$/;

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function dbGet(key) {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const req = db.transaction(STORE, 'readonly').objectStore(STORE).get(key);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

async function dbPut(key, value) {
  const db = await openDb();
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

async function getConsent() {
  const value = await dbGet(CONSENT_KEY);
  return CONSENT_VALUES.includes(value) ? value : null;
}

// content script가 만든 보고에서 정해진 항목만 다시 꺼냄 (세부 이름 검사는 Worker에서 한 번 더)
function buildReport(r) {
  if (!r || !REPORT_SITES.includes(r.site) || !REPORT_KINDS.includes(r.kind)) return null;
  if (typeof r.selectorVersion !== 'string' || !SELECTOR_VERSION_RE.test(r.selectorVersion)) return null;
  const counts = {};
  for (const f of COUNT_FIELDS) {
    if (!BUCKETS.includes(r.counts?.[f])) return null;
    counts[f] = r.counts[f];
  }
  const report = {
    site: r.site,
    kind: r.kind,
    version: chrome.runtime.getManifest().version,
    selectorVersion: r.selectorVersion,
    counts,
    candidates: Array.isArray(r.candidates) ? r.candidates.slice(0, 5) : []
  };
  if (typeof r.geminiRoot === 'boolean') report.geminiRoot = r.geminiRoot;
  if (r.hints && typeof r.hints === 'object') report.hints = r.hints;
  // 크기 제한: 넘치면 힌트 → 후보 순으로 뺌
  const size = o => new TextEncoder().encode(JSON.stringify(o)).length;
  if (size(report) > REPORT_MAX_BYTES) delete report.hints;
  while (size(report) > REPORT_MAX_BYTES && report.candidates.length) report.candidates.pop();
  return report;
}

async function sendReport(raw) {
  if ((await getConsent()) !== 'granted') return 'no_consent';
  const report = buildReport(raw);
  if (!report) return 'invalid';
  const date = new Date().toISOString().slice(0, 10);
  const sentKey = `sent:${report.site}:${report.kind}:${report.version}:${date}`;
  if (await dbGet(sentKey)) return 'already';
  let status = 'failed';
  try {
    // text/plain: 사전 요청(OPTIONS) 없이 전송
    const res = await fetch(REPORT_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify(report)
    });
    const body = await res.json().catch(() => null);
    if (typeof body?.status === 'string') status = body.status;
  } catch (e) {
    status = 'network';
  }
  // 보냄 / 서버에 이미 있음 → 오늘은 다시 보내지 않음. 실패면 기록하지 않아 다음 고장 때 다시 시도
  if (status === 'sent' || status === 'duplicate') await dbPut(sentKey, 1);
  return status;
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  // 이 확장의 content script에서 온 메시지만 처리
  if (sender.id !== chrome.runtime.id || !msg || typeof msg.type !== 'string') return false;

  if (msg.type === 'aicus:getConsent') {
    getConsent()
      .then(consent => sendResponse({ ok: true, consent }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }

  if (msg.type === 'aicus:setConsent') {
    if (!CONSENT_VALUES.includes(msg.value)) {
      sendResponse({ ok: false });
      return false;
    }
    dbPut(CONSENT_KEY, msg.value)
      .then(() => sendResponse({ ok: true, consent: msg.value }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }

  if (msg.type === 'aicus:report') {
    sendReport(msg.report)
      .then(status => sendResponse({ ok: true, status }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }

  return false;
});

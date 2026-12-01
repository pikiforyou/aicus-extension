// Aicus service worker: 오류 정보 보내기 동의 저장
// 동의는 확장 안 IndexedDB에만 저장 (사이트 페이지 스크립트가 읽거나 바꿀 수 없음, 새 권한 불필요)
// 값: 'granted'(보내기 허용) / 'declined'(안 함) / 없음(아직 묻지 않음)

const DB_NAME = 'aicus';
const STORE = 'settings';
const CONSENT_KEY = 'reportConsent';
const CONSENT_VALUES = ['granted', 'declined'];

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

  return false;
});

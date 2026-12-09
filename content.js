// ===== 0. 진단 기록 =====
// 페이지 콘솔에서 localStorage.aicusDebug = '1' 후 새로고침하면 켜짐 (끄기: localStorage.removeItem('aicusDebug'))
// 개수/위치/시간만 기록하고 대화 텍스트는 기록하지 않음
const AICUS_DEBUG = (() => {
  try { return localStorage.getItem('aicusDebug') === '1'; } catch (e) { return false; }
})();
const debugLog = (label, data) => {
  if (!AICUS_DEBUG) return;
  if (data === undefined) console.log(`[aicus-debug] ${label}`);
  else console.log(`[aicus-debug] ${label}`, JSON.stringify(data));
};

// ===== 1. 사이트별 설정 =====
// 사이트 화면이 바뀌면 해당 사이트 항목만 고친다 (선택자는 실측값만 사용, selectorVersion도 함께 올림)
//   match:          hostname 판별
//   userMessage:    질문 요소 선택자
//   visibleOnly:    숨겨진 질문 요소 제외 여부
//   turns:          대화 턴(TURN_KEY_ATTR) 단위로 그려지는 사이트인지 (가상화 → 누적 목록 사용)
//   relevantWithin: 이 영역 안의 변화도 다시 스캔할 변화로 봄
//   findUserMessages: (선택) 질문 요소를 찾는 방식이 다를 때만
//   extract:        질문 요소 → 질문 텍스트
// 사이트마다 다른 동작은 아래 항목으로만 둔다 (없으면 공통 기본 동작, 다른 사이트에 영향 없음)
//   findRenamedKey: (선택) 처음 보는 턴 키가 기존 질문의 키가 바뀐 것인지 판정 → 기존 키 또는 null
//   topLoad:        (선택) 전체 불러오기 때 맨 위에서 이전 메시지를 받아오는 방식
//                   { wheel: 위로 휠 신호 보낼지, waitMs: 변화 기다리는 시간, maxMs: 맨 위 단계 최대 시간 }
//   moreAbove:      (선택) "전체 질문을 보려면 ⇅" 안내를 띄울 조건
//                   'gap'(기본): 위쪽에 빈 공간(가상화로 빠진 턴)이 보이면 / 'untilLoaded': 전체 불러오기 전까지 항상
//   wheelBeforeJump: (선택) 질문으로 이동하기 직전에 위로 휠 신호를 보낼지 (사이트가 화면을 맨 아래에 붙잡아 둘 때)
//                   맨 아래로 끌려 돌아가면 휠 신호와 이동을 최대 2번 다시 시도
//   multiQuestionTurns: (선택) 한 턴에 질문이 여러 개 들어갈 수 있는지 → 질문 키에 턴 안 순서를 붙임
//   assistantMessage: 답변 요소 선택자 (실측값)
//   countEvidence({ turns }): 질문이 있어야 할 증거 개수. 질문이 0개인데 이 값이 evidenceMin 이상이면 질문 선택자 고장으로 봄
//                   turns: 지금 그려진 바깥쪽 턴(보이는 것만). 이미지 질문처럼 글 질문이 없을 수 있는 경우는 빼고 셈
//   evidenceMin:    위 증거의 최소 개수 (오탐 방지)
//   smoothJumpMaxScreens: (선택) 질문이 화면 높이의 몇 배보다 멀면 부드럽게 말고 바로 이동 (없으면 항상 부드럽게)
//   positionFromBottom: (선택) 화면 밖 질문으로 갈 때 저장 위치를 대화 끝에서부터의 거리로 계산 (없으면 위에서부터)

// 대화 턴 키 (Claude, ChatGPT 실측 공통): 질문/답변 턴마다 붙는 고유 UUID
const TURN_KEY_ATTR = 'data-turn-key';

const SITES = {
  chatgpt: {
    match: h => h.includes('openai.com') || h.includes('chatgpt.com'),
    selectorVersion: '2026.12.1',
    userMessage: '[data-user-message-bubble="true"]',
    // 답변 영역 표시 제목 (실측: 보이는 턴마다 H4[data-conversation-role] user/assistant 1개씩,
    // data-message-author-role은 0개라 사용 안 함)
    assistantMessage: '[data-conversation-role="assistant"]',
    // 한 턴에 질문+답변이 함께 있음 (실측: 보이는 턴 수 = 보이는 질문 수 3/3, 5/5)
    // 질문 쪽에 이미지가 있는 턴은 뺌: 이미지만 보낸 질문 턴(말풍선 없음, 실측)
    // 질문 이미지는 답변 요소보다 앞, 웹 검색 출처 아이콘은 답변 요소보다 뒤 (실측: 그림+텍스트 질문 pre1/post1, 텍스트만 pre0/post2)
    // 답변 요소를 못 찾으면 이미지가 하나라도 있는 턴은 뺌 (오탐 방지)
    countEvidence({ turns }) {
      return turns.filter(t => {
        const imgs = [...t.querySelectorAll('img')];
        const answer = t.querySelector(this.assistantMessage);
        if (!answer) return imgs.length === 0;
        return !imgs.some(img => img.compareDocumentPosition(answer) & Node.DOCUMENT_POSITION_FOLLOWING);
      }).length;
    },
    evidenceMin: 2,
    // 다른 대화로 이동해도 이전 대화의 질문을 숨긴 채 DOM에 남겨두므로 보이는 것만 사용
    visibleOnly: true,
    turns: true,
    relevantWithin: '[data-testid*="conversation"]',
    extract: el => el.textContent?.trim(),
    // 답변 생성 중 같은 질문의 턴 키가 1~2번 바뀌고 질문 요소도 새로 만들어짐 (실측)
    // candidates: 지금 화면에 없는 기존 항목들 [{ key, text, element }]
    // 같은 요소를 우선, 없으면 같은 텍스트이면서 요소가 DOM에서 빠진 항목
    findRenamedKey(el, text, candidates) {
      const sameEl = candidates.find(q => q.element === el);
      if (sameEl) return sameEl.key;
      const sameText = candidates.filter(q => q.text === text && (!q.element || !q.element.isConnected));
      return sameText.length ? sameText[sameText.length - 1].key : null;
    },
    // 맨 위로 이동만 해서는 이전 메시지를 안 불러오고, 위로 휠 입력이 있어야 몇 개씩 불러옴 (실측 약 1.4초 후)
    // waitMs는 첫 휠 신호부터 잼 (실측 1.4초의 약 1.8배)
    topLoad: { wheel: true, waitMs: 2500, maxMs: 40000 },
    // 이전 메시지를 아예 안 받아온 상태라 위쪽 빈 공간으로 판정할 수 없음 (실측: 11개 중 5개만, 빈 공간 없음)
    moreAbove: 'untilLoaded',
    // 새로고침 직후·답변이 끝난 직후에는 화면을 맨 아래에 붙잡아 둬서, 위로 이동해도 0.7초 뒤 맨 아래로 돌아감
    // (실측 fromBottom 0). 사용자 휠 입력이 있으면 풀림: 휠 신호 1번 후 같은 이동 성공 (fromBottom 9693)
    wheelBeforeJump: true,
    // 답변 중에 보낸 질문은 앞 질문과 같은 턴에 들어감 (실측: 턴 4개에 질문 6개)
    multiQuestionTurns: true,
    // 부드럽게 이동하는 도중 화면을 다시 그려 위치가 어긋남 (실측 top -1019, 답변 중 top -5에서 멈춤)
    smoothJumpMaxScreens: 1.5,
    // 맨 아래로 끌려간 뒤 같은 위치로 가면 한참 위 질문이 나옴 (실측: 목표 9번인데 3번 근처) → 끝에서부터 거리 사용
    positionFromBottom: true
  },
  claude: {
    match: h => h.includes('claude.ai'),
    selectorVersion: '2026.12.1',
    userMessage: '[data-testid="user-message"]',
    // 답변 턴은 턴 요소 자신이 assistant-message (실측: 23턴 중 12, 안쪽 요소가 아님)
    assistantMessage: '[data-testid="assistant-message"]',
    // 질문과 답변이 각각 별도 턴 → 답변이 아닌 턴 = 질문 턴 (실측: 23턴, 증거 11 = 질문 11)
    // 이미지가 있는 턴은 뺌: 이미지만 보낸 질문 턴(user-message 없음), 파일/이미지를 만든 답변 턴 (실측)
    countEvidence({ turns }) {
      return turns.filter(t => !t.matches(this.assistantMessage) && !t.querySelector('img')).length;
    },
    evidenceMin: 2,
    visibleOnly: false,
    turns: true,
    relevantWithin: '[data-testid*="conversation"]',
    extract: el => {
      const p = el.querySelector('p.whitespace-pre-wrap');
      return p ? p.textContent?.trim() : el.textContent?.trim();
    },
    // 맨 위에 닿으면 스스로 이전 메시지를 받아와 위에 붙임 → 1초 변화 없을 때까지 대기 (실측)
    topLoad: { wheel: false, waitMs: 1000, maxMs: 20000 }
  },
  gemini: {
    match: h => h.includes('gemini.google.com') || h.includes('bard.google.com'),
    selectorVersion: '2026.12.1',
    userMessage: '.user-query-bubble-with-background',
    // 질문마다 답변 1개 (실측: model-response 수 = 질문 수 2/2, 7/7, 새 대화 0)
    assistantMessage: 'model-response',
    // 보이는 답변 수 - 이미지가 있는 질문 수 (이미지만 보낸 질문은 말풍선 없음, 실측)
    // user-query 이름이 바뀌어도 빼는 수가 0이 될 뿐이라 감지는 유지됨
    countEvidence() {
      const answers = Array.from(document.querySelectorAll(this.assistantMessage))
        .filter(el => el.checkVisibility()).length;
      const imageQuestions = Array.from(document.querySelectorAll('user-query'))
        .filter(q => q.querySelector('img')).length;
      return Math.max(0, answers - imageQuestions);
    },
    evidenceMin: 3,
    visibleOnly: false,
    turns: false,
    relevantWithin: 'main[role="main"]',
    // 말풍선 안의 질문 텍스트 요소를 사용 (없으면 말풍선 자체)
    findUserMessages() {
      const root = document.querySelector('main[role="main"]') ||
                   document.querySelector('[aria-label="Chat history"]') ||
                   document.body;
      const bubbles = Array.from(root.querySelectorAll(this.userMessage));
      return bubbles.map(bubble =>
        bubble.querySelector('.query-text-line, .query-text.gds-body-l, [id^="user-query-content-"] > span') || bubble
      ).filter((el, index, arr) => arr.indexOf(el) === index);
    },
    // 화면낭독기용 숨김 제목(h5.cdk-visually-hidden: "말씀하신 내용 " + 질문 앞부분)을 제외하고 추출
    extract: el => {
      const clone = el.cloneNode(true);
      clone.querySelectorAll('.cdk-visually-hidden').forEach(h => h.remove());
      let text = clone.textContent?.trim();
      if (!text) {
        const textElements = clone.querySelectorAll('p, div, span');
        text = Array.from(textElements)
          .map(t => t.textContent?.trim())
          .filter(t => t && t.length > 5)
          .join(' ');
      }
      return text;
    }
  }
};

// ===== 1-0. 질문 목록이 비었을 때 고장 판정 (순수 함수) =====
// s: { raw: 질문 요소 수, valid: 쓸 수 있는 질문 수, evidence: 질문이 있어야 할 증거 수(없으면 null), evidenceMin }
// 'extract': 질문 요소는 있는데 텍스트를 못 뽑음 / 'selector': 질문 요소가 없는데 질문 턴은 그려져 있음 / null: 보류
// 새 대화, 로딩 중, 이미지만 보낸 대화는 null (오탐 방지가 우선)
function judgeEmptyList(s) {
  if (s.raw >= 2 && s.valid === 0) return 'extract';
  if (s.raw === 0 && s.evidence != null && s.evidenceMin != null && s.evidence >= s.evidenceMin) return 'selector';
  return null;
}

// 판정 간격: 보류면 3 → 6 → 12 → 24초 뒤 다시 보고 끝 / 판정이 나오면 3초 뒤 한 번 더 같은지 확인
const EMPTY_CHECK_DELAYS = [3000, 6000, 12000, 24000];
const EMPTY_CHECK_CONFIRM_MS = 3000;

// ===== 1-0-1. 고장 시 질문 선택자 후보 (구조만, 추천일 뿐 자동 적용하지 않음) =====
// 텍스트, id, aria-*, title, href, src 등은 보지 않음. 이름은 영문 소문자, -, _ 만 통과 (숫자·공백이 있으면 버림)
// 보고 Worker(report.js)와 같은 규칙
const CANDIDATE_NAME_RE = /^[a-z][a-z_-]{0,40}$/;
const CANDIDATE_TAG_RE = /^[a-z][a-z0-9-]{0,30}$/;
// 값까지 볼 수 있는 구조 속성 (그 외 속성은 이름만)
const CANDIDATE_VALUE_ATTRS = ['data-testid', 'data-message-author-role', 'data-conversation-role', 'data-turn', 'role'];
const CANDIDATE_SKIP_ATTRS = new Set(['id', 'class', 'style', 'title', 'href', 'src', 'srcset', 'alt',
  'placeholder', 'value', 'name', 'for', 'tabindex', 'dir', 'lang', 'hidden', TURN_KEY_ATTR]);
const CANDIDATE_SKIP_TAGS = new Set(['script', 'style', 'svg', 'path', 'img', 'picture', 'source', 'video',
  'canvas', 'iframe', 'button', 'input', 'textarea', 'br', 'hr', 'link', 'meta']);
const CANDIDATE_HINT_RE = /user|human|query|prompt|request/;
const CANDIDATE_MAX_SCAN = 4000;
const CANDIDATE_MAX = 5;

const countBucket = n => (n === 0 ? '0' : n === 1 ? '1' : '2+');

// 기존 선택자에 쓰인 속성 이름과 클래스 이름
function selectorNames(selector) {
  return {
    attrs: [...selector.matchAll(/\[([a-zA-Z_-]+)/g)].map(m => m[1].toLowerCase()).filter(n => CANDIDATE_NAME_RE.test(n)),
    classes: [...selector.matchAll(/\.([a-zA-Z_-]+)/g)].map(m => m[1]).filter(n => CANDIDATE_NAME_RE.test(n))
  };
}

// 요소 → { tag, attrs, values, classes } (구조 정보만)
function describeElement(el) {
  const tag = el.tagName.toLowerCase();
  const attrs = [];
  const values = {};
  for (const { name, value } of el.attributes) {
    if (CANDIDATE_SKIP_ATTRS.has(name) || name.startsWith('aria-') || !CANDIDATE_NAME_RE.test(name)) continue;
    attrs.push(name);
    if (CANDIDATE_VALUE_ATTRS.includes(name) && CANDIDATE_NAME_RE.test(value)) values[name] = value;
  }
  const classes = [...el.classList].filter(c => CANDIDATE_NAME_RE.test(c)).sort().slice(0, 6);
  return { tag, attrs: attrs.sort().slice(0, 8), values, classes };
}

// roots 안(답변 요소 안은 제외)에서 같은 모양 요소끼리 묶어 점수를 매김
// 점수: 2개 이상 20 / 보이는 요소 15 / 이름에 user·query 등 30 / 기존 선택자와 이름 겹침 20 / 개수 = 질문 턴 수 15
function collectCandidates({ roots, excludeSelector, oldSelector, expected }) {
  const old = selectorNames(oldSelector || '');
  const groups = new Map();
  let scanned = 0;
  outer:
  for (const root of roots) {
    for (const el of root.querySelectorAll('*')) {
      if (++scanned > CANDIDATE_MAX_SCAN) break outer;
      const tag = el.tagName.toLowerCase();
      if (CANDIDATE_SKIP_TAGS.has(tag) || !CANDIDATE_TAG_RE.test(tag)) continue;
      if (excludeSelector && el.closest(excludeSelector)) continue;
      const d = describeElement(el);
      if (!d.attrs.length && !d.classes.length) continue;
      // 글이 들어 있는 요소만 (내용은 읽지 않고 비었는지만 확인)
      if (!el.textContent.trim()) continue;
      const sig = JSON.stringify(d);
      let g = groups.get(sig);
      if (!g) groups.set(sig, g = { ...d, n: 0, visible: 0 });
      g.n += 1;
      if (el.checkVisibility()) g.visible += 1;
    }
  }

  const scored = [...groups.values()].map(g => {
    const names = [...g.attrs, ...Object.values(g.values), ...g.classes].join(' ');
    const sharesOld = g.attrs.some(a => old.attrs.includes(a)) ||
      g.classes.some(c => c.length >= 4 && old.classes.some(o => o.includes(c) || c.includes(o)));
    let score = 0;
    if (g.n >= 2) score += 20;
    if (g.visible > 0) score += 15;
    if (CANDIDATE_HINT_RE.test(names)) score += 30;
    if (sharesOld) score += 20;
    if (expected > 0 && g.n === expected) score += 15;
    return { g, score };
  });
  scored.sort((a, b) => b.score - a.score || Math.abs(a.g.n - expected) - Math.abs(b.g.n - expected));
  return scored.slice(0, CANDIDATE_MAX).map(({ g, score }) => ({
    tag: g.tag, attrs: g.attrs, values: g.values, classes: g.classes, count: countBucket(g.n), score
  }));
}

// 원인 힌트: 기존 선택자의 속성/클래스가 아직 있는지, 그 속성에 지금 보이는 값, 질문 턴 바로 아래 요소 모양
function collectSelectorHints({ oldSelector, questionTurns }) {
  const old = selectorNames(oldSelector || '');
  const oldAttrs = old.attrs.map(name => {
    const els = document.querySelectorAll(`[${name}]`);
    // 질문 턴 안의 값을 먼저 (문서 순서대로면 사이드바 값만 채워짐, 실측 Claude)
    const inTurns = questionTurns.flatMap(t => [...t.querySelectorAll(`[${name}]`)]);
    const values = [...new Set([...inTurns, ...els].map(el => el.getAttribute(name)).filter(v => CANDIDATE_NAME_RE.test(v)))].slice(0, 5);
    return { name, count: countBucket(els.length), values };
  });
  const oldClasses = old.classes.map(name => ({ name, count: countBucket(document.getElementsByClassName(name).length) }));
  const seen = new Set();
  const turnChildren = [];
  for (const turn of questionTurns.slice(0, 3)) {
    for (const child of turn.children) {
      const tag = child.tagName.toLowerCase();
      if (!CANDIDATE_TAG_RE.test(tag)) continue;
      const { attrs } = describeElement(child);
      const sig = tag + ':' + attrs.join(',');
      if (seen.has(sig) || turnChildren.length >= 8) continue;
      seen.add(sig);
      turnChildren.push({ tag, attrs });
    }
  }
  return { oldAttrs, oldClasses, turnChildren };
}

// ===== 1-1. 사이트 어댑터: SITES 설정을 읽어 동작 =====
class ChatSiteAdapter {
  constructor() {
    this.hostname = window.location.hostname;
    this.siteId = Object.keys(SITES).find(id => SITES[id].match(this.hostname)) || null;
    this.site = this.siteId ? SITES[this.siteId] : null;
  }

  getUserMessages() {
    const site = this.site;
    if (!site) return [];
    if (site.findUserMessages) return site.findUserMessages();
    const elements = Array.from(document.querySelectorAll(site.userMessage));
    return site.visibleOnly ? elements.filter(el => this.isElementVisible(el)) : elements;
  }

  // display:none 등으로 숨겨진 요소 제외 (checkVisibility 미지원 브라우저는 offsetParent로 판정)
  isElementVisible(el) {
    return typeof el.checkVisibility === 'function'
      ? el.checkVisibility()
      : el.offsetParent !== null;
  }

  extractText(container) {
    return this.site ? this.site.extract(container) : (container.textContent?.trim() || '');
  }

  // 대화 턴(질문 또는 답변) 자체가 그려지거나 빠졌는지: 긴 대화는 처음에 답변 턴만 그려지므로
  // 질문뿐 아니라 턴 단위 변화에도 다시 스캔해야 함
  // 턴 "안쪽" 변화(답변 생성 중 글자 추가)는 포함하지 않음 → 스트리밍 중 스캔이 늘지 않음
  isTurnNode(node) {
    return node.matches(`[${TURN_KEY_ATTR}]`) || !!node.querySelector(`[${TURN_KEY_ATTR}]`);
  }

  // 다시 스캔해야 할 변화인지: 질문 요소 / 턴 단위 추가·삭제 / relevantWithin 영역 안 변화
  isRelevantChatNode(node) {
    if (node.nodeType !== Node.ELEMENT_NODE) return false;
    const site = this.site;
    if (!site) return false;
    return node.matches(site.userMessage) ||
           !!node.querySelector(site.userMessage) ||
           (site.turns && this.isTurnNode(node)) ||
           !!node.closest(site.relevantWithin); // closest는 자기 자신도 포함
  }

  // 질문 요소가 하나라도 있는지 (목록이 비었을 때 안내 문구 선택용)
  // 새 대화 / 로딩 중 / 선택자 고장은 구분하지 않음 → 구분은 v1.3.0 selfCheck에서
  hasQuestionElements() {
    const site = this.site;
    if (!site) return false;
    const elements = document.querySelectorAll(site.userMessage);
    return site.visibleOnly
      ? Array.from(elements).some(el => this.isElementVisible(el))
      : elements.length > 0;
  }
}

// ===== 1-2. 별표 저장소 =====
// 사이트 localStorage 'aicusStars' = { 대화 경로: [질문 키, ...] } — 질문 텍스트는 저장하지 않음
// 저장소를 쓸 수 없으면(차단 등) 이번 화면에서만 기억
const STAR_STORAGE_KEY = 'aicusStars';
const STAR_MAX_CONVERSATIONS = 300; // 오래된 대화부터 정리

const createStarStore = () => {
  let data = {};
  let storageOk = false;

  // 다른 탭에서 바꾼 내용을 덮어쓰지 않도록 바꾸기 직전마다 다시 읽음
  const load = () => {
    let raw;
    try {
      raw = localStorage.getItem(STAR_STORAGE_KEY);
      storageOk = true;
    } catch (e) {
      return; // 저장소 차단: 메모리 값 유지
    }
    try {
      const parsed = JSON.parse(raw || '{}');
      data = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch (e) {
      data = {}; // 깨진 값은 버리고 새로 시작
    }
  };
  const save = () => {
    if (!storageOk) return;
    try {
      localStorage.setItem(STAR_STORAGE_KEY, JSON.stringify(data));
    } catch (e) {
      // 저장 실패(용량 초과 등): 이번 화면에서만 유지
    }
  };

  load();
  return {
    has(conv, key) {
      return Array.isArray(data[conv]) && data[conv].includes(key);
    },
    // 켜고 끄기 → 바뀐 상태(true = 켜짐)
    toggle(conv, key) {
      load();
      const list = Array.isArray(data[conv]) ? data[conv] : [];
      const on = !list.includes(key);
      const next = on ? [...list, key] : list.filter(k => k !== key);
      delete data[conv]; // 최근에 쓴 대화를 뒤로 보내 오래된 것부터 정리
      if (next.length) data[conv] = next;
      const convs = Object.keys(data);
      while (convs.length > STAR_MAX_CONVERSATIONS) delete data[convs.shift()];
      save();
      return on;
    },
    // 질문 키가 바뀐 경우(ChatGPT) 별표도 따라감
    rename(conv, oldKey, newKey) {
      if (!this.has(conv, oldKey)) return;
      load();
      const list = Array.isArray(data[conv]) ? data[conv] : [];
      data[conv] = list.map(k => (k === oldKey ? newKey : k));
      save();
    }
  };
};

// 꼭짓점이 둥근 별 아이콘 (Lucide "star", ISC 라이선스). 켜짐/꺼짐은 CSS의 채우기 색으로만 구분
const STAR_ICON = '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z"/></svg>';

// 키가 없는 사이트(Gemini)용: 질문 텍스트 → 짧은 해시 (FNV-1a 32bit, 텍스트 복원 불가)
const hashText = (text) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return 'h' + (h >>> 0).toString(36);
};

// ===== 2. 최적화된 MutationObserver =====
class OptimizedObserver {
  constructor(callback, adapter) {
    this.callback = callback;
    this.adapter = adapter;
    this.observer = null;
    this.debounceTimer = null;
    this.lastScanTime = 0;
    this.scanCooldown = 1000; // 1초 쿨다운
    this.isObserving = false;
    
    // SPA 감지를 위한 URL 추적
    this.lastUrl = window.location.href;
    this.urlCheckTimer = null;
  }

  start() {
    if (this.isObserving) return;
    
    // MutationObserver 시작
    this.observer = new MutationObserver((mutations) => {
      this.handleMutations(mutations);
    });

    this.observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: false // attributes 감시 비활성화로 성능 향상
    });

    // URL 변화 감지 설정
    this.setupUrlWatcher();

    this.isObserving = true;
    debugLog('observer started');
  }

  stop() {
    if (this.observer) {
      this.observer.disconnect();
      this.observer = null;
    }

    this.clearTimers();
    this.cleanupUrlWatcher();
    this.isObserving = false;
    
    debugLog('observer stopped');
  }

  setupUrlWatcher() {
    // content script는 isolated world에서 실행되므로 history.pushState를 덮어써도
    // 페이지(SPA)의 호출을 가로챌 수 없다 → popstate + URL 폴링으로 감지

    // popstate 이벤트
    this.popstateHandler = () => this.onUrlChange();
    window.addEventListener('popstate', this.popstateHandler);

    // Navigation API: 페이지의 pushState도 isolated world에서 즉시 감지됨 (실측 확인)
    if (window.navigation) {
      this.navigationHandler = () => this.onUrlChange();
      window.navigation.addEventListener('currententrychange', this.navigationHandler);
    }

    // URL 변화 주기적 체크 (fallback - 가벼운 체크)
    this.urlCheckTimer = setInterval(() => {
      if (window.location.href !== this.lastUrl) {
        this.onUrlChange();
      }
    }, 2000); // 2초마다 URL만 체크
  }

  cleanupUrlWatcher() {
    // 이벤트 리스너 제거
    if (this.popstateHandler) {
      window.removeEventListener('popstate', this.popstateHandler);
    }
    if (this.navigationHandler && window.navigation) {
      window.navigation.removeEventListener('currententrychange', this.navigationHandler);
    }
    
    // 타이머 정리
    if (this.urlCheckTimer) {
      clearInterval(this.urlCheckTimer);
      this.urlCheckTimer = null;
    }

    clearTimeout(this.urlScanTimer);
  }

  onUrlChange() {
    const newUrl = window.location.href;
    if (newUrl !== this.lastUrl) {
      debugLog('url changed');
      this.lastUrl = newUrl;
      // 이전 대화 목록을 즉시 비우거나 기억해 둔 목록으로 교체 (DOM 로딩을 기다리지 않음)
      if (this.onUrlChanged) {
        this.onUrlChanged();
      }

      // URL 변경 시 잠시 후 스캔 (DOM 로딩 대기)
      clearTimeout(this.urlScanTimer);
      this.urlScanTimer = setTimeout(() => {
        this.forceScan();
      }, 500);
    }
  }

  handleMutations(mutations) {
    // 채팅 관련 변화만 필터링
    const relevantMutations = mutations.filter(mutation => {
      if (mutation.type === 'childList') {
        const addedNodes = Array.from(mutation.addedNodes);
        const removedNodes = Array.from(mutation.removedNodes);
        
        // 추가되거나 제거된 노드 중 채팅 관련 노드가 있는지 확인
        return [...addedNodes, ...removedNodes].some(node => 
          this.adapter.isRelevantChatNode(node)
        );
      }
      return false;
    });

    if (relevantMutations.length === 0) {
      return; // 채팅 관련 변화가 없으면 무시
    }

    if (this.onRelevantMutation) {
      this.onRelevantMutation();
    }
    this.debouncedScan();
  }

  debouncedScan() {
    const now = Date.now();
    
    // 쿨다운 체크
    if (now - this.lastScanTime < this.scanCooldown) {
      // 디바운싱: 기존 타이머 취소하고 새로 설정
      if (this.debounceTimer) {
        clearTimeout(this.debounceTimer);
      }
      
      this.debounceTimer = setTimeout(() => {
        this.executeScan();
      }, this.scanCooldown - (now - this.lastScanTime));
      
      return;
    }

    // 즉시 실행
    this.executeScan();
  }

  executeScan() {
    this.lastScanTime = Date.now();
    this.callback();
  }

  forceScan() {
    this.lastScanTime = Date.now();
    this.callback();
  }

  clearTimers() {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
  }
}

// ===== 3. 메인 네비게이터 클래스 =====
class AicusNavigator {
  constructor() {
    this.isVisible = false;
    this.isMinimized = false;
    this.isCollapsed = false;
    this.showSettings = false;
    this.shadowRoot = null;
    this.container = null;
    this.observer = null;
    this.questions = [];

    // 가상화 사이트(Claude, ChatGPT)용 누적 목록: data-turn-key → { key, text, y, element }
    this.questionMap = new Map();
    this.questionOrder = [];
    // 바뀐 질문 키 기록: 이전 키 → 새 키 (ChatGPT). 키가 UUID라 대화끼리 섞이지 않아 탭 동안 유지
    this.renamedKeys = new Map();
    this.questionMapUrl = window.location.href;
    // 같은 탭 안에서 대화별 누적 목록 기억 (메모리만 사용, 저장소 X, 새로고침하면 사라짐)
    this.conversationCache = new Map();
    // 전체 불러오기를 끝까지 마친 대화 / 중간에 멈춘 대화 (안내줄 표시용, 메모리만)
    this.fullyLoadedUrls = new Set();
    this.missingTurnsUrls = new Set();
    this.loadEndState = null; // { url, kind: 'cancelled' | 'incomplete' }
    this.scroller = null;
    this.previewTooltip = null;
    this.donationModal = null;

    // 설정값
    this.settings = {
      accentColor: '#BCBAE6',
      theme: 'auto'
    };
    
    // 색상 팔레트
    this.colorPalette = [
      { name: 'Lavender', color: '#BCBAE6' },
      { name: 'Blue', color: '#3b82f6' },
      { name: 'Mint Green', color: '#AFE6AC' },
      { name: 'Sky Blue', color: '#C3E9DB' },
      { name: 'Soft Yellow', color: '#F0F0B1' },
      { name: 'Baby Pink', color: '#EEC2C5' },
      { name: 'Lilac', color: '#E0A0E6' },
      { name: 'Peach Fuzz', color: '#FFBE98' },
      { name: 'Soft Coral', color: '#FF9999' },
      { name: 'Sage Green', color: '#B2D3B2' },
      { name: 'Powder Blue', color: '#B8D4E3' },
      { name: 'Cream', color: '#F5F5DC' },
      { name: 'Viva Magenta', color: '#BE3455' },
      { name: 'Electric Blue', color: '#0066CC' },
      { name: 'Vibrant Orange', color: '#FF5722' },
      { name: 'Emerald Green', color: '#00A86B' },
      { name: 'Italian Plum', color: '#5D4E75' },
      { name: 'Living Coral', color: '#FF6F61' }
    ];

    // 고른 색 기억 (사이트 localStorage, 사이트별로 따로 저장됨)
    this.restoreAccentColor();

    // 별표 (사이트 localStorage, 대화 경로 + 질문 키만 저장)
    this.stars = createStarStore();
    // 즐겨찾기 기능 사용 여부 (기본 꺼짐: 원래 쓰던 목록 그대로)
    this.starsEnabled = false;
    this.restoreStarsEnabled();

    // 오류 정보 보내기 동의 (확장 service worker에 저장): undefined 아직 모름 / null 묻지 않음 / 'granted' / 'declined'
    this.reportConsent = undefined;

    // 어댑터 초기화
    this.adapter = new ChatSiteAdapter();
    
    this.init();
  }

  init() {
    this.createShadowDOM();
    this.setupMutationObserver();
    this.scanForQuestions();
    this.show();
    this.loadReportConsent();

    // 다크모드 변경 감지
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    mediaQuery.addEventListener('change', () => this.updateTheme());
  }

  setupMutationObserver() {
    // 최적화된 옵저버 사용
    this.observer = new OptimizedObserver(
      () => this.scanForQuestions(),
      this.adapter
    );
    this.observer.onRelevantMutation = () => this.captureRendered();
    this.observer.onUrlChanged = () => this.showListForCurrentUrl();
    this.observer.start();
  }

  // 진단용: 대화 이동 후 경과 시간과 그 시점 DOM 상태 (개수만)
  debugDomState(label) {
    if (!AICUS_DEBUG) return;
    debugLog(label, {
      ms: Math.round(performance.now() - (this.navAt || 0)),
      user: this.adapter.getUserMessages().length,
      turns: this.getRenderedTurns().length,
      turnsAll: document.querySelectorAll(`[${TURN_KEY_ATTR}]`).length,
      map: this.questionMap.size,
      list: this.questions.length,
      evidence: this.countEvidence()
    });
  }

  // 질문이 있어야 할 증거 개수 (SITES.countEvidence, 없으면 null)
  countEvidence() {
    const site = this.adapter.site;
    if (!site?.countEvidence) return null;
    return site.countEvidence({ turns: site.turns ? this.getRenderedTurns() : [] });
  }

  // ----- 질문 목록이 비었을 때 고장 판정 -----
  // 목록이 0개로 그려질 때 시작, 질문이 잡히거나 대화가 바뀌거나 패널이 닫히면 중단
  // 대화(주소)마다 한 번만: 확정(brokenState)되거나 끝까지 보류면 같은 주소에서 다시 시작하지 않음

  // 판정에 쓰는 개수 (개수만, 텍스트 없음)
  collectEmptyState() {
    const site = this.adapter.site;
    const userMessages = this.adapter.getUserMessages();
    const valid = userMessages.filter(el => this.isValidQuestion(this.adapter.extractText(el))).length;
    return {
      raw: site ? document.querySelectorAll(site.userMessage).length : 0,
      visible: userMessages.length,
      valid,
      turns: this.getRenderedTurns().length,
      answers: site?.assistantMessage ? document.querySelectorAll(site.assistantMessage).length : 0,
      evidence: this.countEvidence(),
      evidenceMin: site?.evidenceMin ?? null
    };
  }

  // 고장 확정 시 한 번만: 질문 선택자 후보와 원인 힌트 (구조 정보만)
  collectBrokenDetails() {
    const site = this.adapter.site;
    if (!site) return { candidates: [], hints: null };
    const turns = site.turns ? this.getRenderedTurns() : [];
    const questionTurns = site.assistantMessage ? turns.filter(t => !t.matches(site.assistantMessage)) : turns;
    const roots = turns.length ? turns : [document.querySelector('main') || document.body];
    return {
      candidates: collectCandidates({
        roots,
        excludeSelector: site.assistantMessage || null,
        oldSelector: site.userMessage,
        expected: this.countEvidence() ?? 0
      }),
      hints: collectSelectorHints({ oldSelector: site.userMessage, questionTurns })
    };
  }

  startEmptyCheck() {
    const url = window.location.href;
    if (this.emptyCheck || this.emptyCheckDoneUrl === url) return;
    this.emptyCheck = { url, step: 0, last: null, timer: null };
    this.scheduleEmptyCheck(EMPTY_CHECK_DELAYS[0]);
  }

  scheduleEmptyCheck(ms) {
    clearTimeout(this.emptyCheck.timer);
    this.emptyCheck.timer = setTimeout(() => this.runEmptyCheck(), ms);
  }

  runEmptyCheck() {
    const check = this.emptyCheck;
    if (!check) return;
    if (window.location.href !== check.url || this.questions.length > 0) {
      this.resetEmptyCheck();
      return;
    }
    // 전체 불러오기 중 / 탭이 가려짐: 이번 차례는 세지 않고 미룸
    if (this.isLoadingAll || document.hidden) {
      this.scheduleEmptyCheck(EMPTY_CHECK_CONFIRM_MS);
      return;
    }

    // 판정에 쓰는 개수는 raw/visible이 다를 수 있어 visible 기준 (ChatGPT는 숨긴 이전 대화 질문이 raw에 섞임)
    const state = this.collectEmptyState();
    const kind = judgeEmptyList({ ...state, raw: state.visible });
    debugLog('empty check', { step: check.step, kind, ...state });

    if (kind && kind === check.last) {
      // 같은 판정 연속 2번 → 확정 (안내·전송은 다음 단계에서 이 값을 사용)
      this.brokenState = { url: check.url, kind, state, ...this.collectBrokenDetails() };
      debugLog('broken', { kind, ...state });
      debugLog('candidates', this.brokenState.candidates);
      debugLog('hints', this.brokenState.hints);
      this.maybeSendReport();
      this.finishEmptyCheck();
      // 빈 목록 자리에 안내문 표시 (finish 후라 판정을 다시 시작하지 않음)
      this.updateQuestionsList();
      return;
    }
    check.last = kind;
    if (kind) {
      this.scheduleEmptyCheck(EMPTY_CHECK_CONFIRM_MS);
      return;
    }
    check.step += 1;
    if (check.step >= EMPTY_CHECK_DELAYS.length) {
      debugLog('empty check done', { kind: null });
      this.finishEmptyCheck();
      return;
    }
    this.scheduleEmptyCheck(EMPTY_CHECK_DELAYS[check.step]);
  }

  // 이 주소에서는 더 검사하지 않음 (판정 결과 brokenState는 유지)
  finishEmptyCheck() {
    if (this.emptyCheck) clearTimeout(this.emptyCheck.timer);
    this.emptyCheckDoneUrl = this.emptyCheck?.url ?? null;
    this.emptyCheck = null;
  }

  // 중단하고 판정 결과도 지움 (질문이 잡힘 / 대화 바뀜 / 패널 닫힘)
  resetEmptyCheck() {
    if (this.emptyCheck) clearTimeout(this.emptyCheck.timer);
    this.emptyCheck = null;
    this.emptyCheckDoneUrl = null;
    this.brokenState = null;
  }

  scanForQuestions() {
    let userMessages = this.adapter.getUserMessages();
    this.debugDomState('scan');

    // 다른 대화로 이동했으면 누적 목록 초기화 (URL 폴링 2초를 기다리지 않고 스캔 시점에 바로 판정)
    this.resetIfUrlChanged();

    // 안정적인 키(data-turn-key)가 있는 사이트는 화면 밖으로 빠진 질문도 유지하도록 누적
    if (this.isKeyedMode(userMessages)) {
      this.mergeKeyedQuestions(userMessages);
      return;
    }

    // 위→아래 정렬
    userMessages.sort((a, b) => {
      const rectA = a.getBoundingClientRect();
      const rectB = b.getBoundingClientRect();
      
      if (Math.abs(rectA.top - rectB.top) > 10) {
        return rectA.top - rectB.top;
      }
      
      const position = a.compareDocumentPosition(b);
      return (position & Node.DOCUMENT_POSITION_FOLLOWING) ? -1 : 1;
    });

    // 텍스트 추출
    const questions = [];
    userMessages.forEach((container, index) => {
      const text = this.adapter.extractText(container);

      // 2글자 이상 허용하되 시스템 텍스트는 제외
      if (text && this.isValidQuestion(text)) {      
        questions.push({
          text: text,
          fullText: text,
          element: container,
          index: index + 1
        });
      }
    });

    this.questions = questions;
    this.updateQuestionsList();
    
    debugLog('found', { questions: questions.length });
  }

  getTurnKey(el) {
    const row = el.closest(`[${TURN_KEY_ATTR}]`);
    return row ? row.getAttribute(TURN_KEY_ATTR) : null;
  }

  // 질문 키: 턴 키 + 턴 안 순서. ChatGPT는 답변 중에 보낸 질문이 앞 질문과 같은 턴에 들어감
  // (실측: 턴 4개에 질문 6개, 턴 하나에 질문 2개). 첫 질문은 턴 키 그대로 두어 저장된 별표와 호환
  // multiQuestionTurns 설정이 있는 사이트만 해당, 나머지는 턴 키 그대로
  getQuestionKey(el) {
    const site = this.adapter.site;
    if (!site?.multiQuestionTurns) return this.getTurnKey(el);
    const row = el.closest(`[${TURN_KEY_ATTR}]`);
    if (!row) return null;
    const key = row.getAttribute(TURN_KEY_ATTR);
    const index = [...row.querySelectorAll(site.userMessage)].indexOf(el);
    return index > 0 ? `${key}#${index}` : key;
  }

  // 지금 그려져 있는 대화 턴(질문+답변, 바깥쪽 것만). Claude/ChatGPT에서 측정 확인
  getRenderedTurns() {
    return [...document.querySelectorAll(`[${TURN_KEY_ATTR}]`)]
      .filter(t => !t.parentElement || !t.parentElement.closest(`[${TURN_KEY_ATTR}]`))
      // ChatGPT는 New Chat 후에도 이전 대화 턴을 숨긴 채 남겨 두므로 보이는 것만
      .filter(t => this.adapter.isElementVisible(t));
  }

  // 누적 목록 방식 사이트인지: 질문이 하나도 안 그려져 있어도(긴 답변만 보이는 위치) 턴이 있으면 해당
  isKeyedMode(userMessages = this.adapter.getUserMessages()) {
    return this.questionMap.size > 0 ||
      userMessages.some(el => this.getTurnKey(el)) ||
      this.getRenderedTurns().length > 0;
  }

  // 스크롤 영역을 찾을 기준 요소: 질문이 없으면 아무 턴이나
  getAnchorElement() {
    return this.adapter.getUserMessages()[0] || this.getRenderedTurns()[0] || null;
  }

  // 질문 요소를 감싸는 스크롤 컨테이너 (overflow auto/scroll 인 첫 조상)
  findScroller(el) {
    if (this.scroller && this.scroller.isConnected && this.scroller.contains(el)) {
      return this.scroller;
    }
    let node = el.parentElement;
    while (node && node !== document.body) {
      const overflowY = getComputedStyle(node).overflowY;
      if ((overflowY === 'auto' || overflowY === 'scroll') && node.scrollHeight > node.clientHeight + 50) {
        this.scroller = node;
        return node;
      }
      node = node.parentElement;
    }
    // 대화가 아직 로딩 중이라 스크롤 영역이 없을 수 있음 → 페이지 전체를 임시로 쓰되 기억하지 않음
    // (기억하면 이후 스크롤 영역이 생겨도 계속 페이지 전체를 스크롤해 불러오기가 바로 끝나 버림)
    return document.scrollingElement;
  }

  // 스크롤 컨테이너 기준 위치 (스크롤해도 변하지 않는 값)
  getScrollY(el, scroller) {
    const top = scroller === document.scrollingElement ? 0 : scroller.getBoundingClientRect().top;
    return Math.round(el.getBoundingClientRect().top - top + scroller.scrollTop);
  }

  resetIfUrlChanged() {
    if (window.location.href !== this.questionMapUrl) {
      this.saveConversationCache();
      const cached = this.conversationCache.get(window.location.href);
      this.questionMap = cached ? new Map(cached.map) : new Map();
      this.questionOrder = cached ? [...cached.order] : [];
      this.questionMapUrl = window.location.href;
      this.scroller = null;
      this.resetEmptyCheck();
      return true;
    }
    return false;
  }

  // URL이 바뀐 순간: 누적 목록 사이트는 DOM을 읽지 않고 바로 비우거나 기억해 둔 목록을 표시
  // (ChatGPT는 이전 대화 질문을 숨긴 채 DOM에 남겨 두므로 이 시점에 DOM을 읽으면 섞일 수 있음)
  showListForCurrentUrl() {
    this.navAt = performance.now();
    this.debugDomState('nav');
    const wasKeyed = this.questionMap.size > 0;
    if (!this.resetIfUrlChanged()) return;
    if (!wasKeyed && this.questionMap.size === 0) return; // Gemini 등은 기존 스캔에 맡김
    this.buildKeyedQuestions();
    this.updateQuestionsList();
  }

  // 떠나는 대화의 목록을 기억 (DOM 요소 참조는 버려 메모리에 붙잡아 두지 않음, 최근 20개까지)
  saveConversationCache() {
    const url = this.questionMapUrl;
    this.conversationCache.delete(url);
    if (this.questionMap.size === 0) return;
    const map = new Map();
    this.questionMap.forEach((q, key) => map.set(key, { ...q, element: null }));
    this.conversationCache.set(url, { map, order: [...this.questionOrder] });
    while (this.conversationCache.size > 20) {
      this.conversationCache.delete(this.conversationCache.keys().next().value);
    }
  }

  // 지금 DOM에 있는 질문을 누적 목록에 병합. 순서는 위치값이 아니라 DOM 순서로 정한다
  // (가상화 사이트는 렌더 직후 위치가 확정되지 않아 위치값 정렬이 뒤섞임)
  // 반환값: 새 질문이 추가되었거나 텍스트가 바뀌었는지
  mergeRendered(userMessages, measure) {
    let changed = false;
    let lastIdx = -1;
    let scroller = null;
    let renderedKeys = null;
    const findRenamedKey = this.adapter.site?.findRenamedKey;

    userMessages.forEach(el => {
      const key = this.getQuestionKey(el);
      if (!key) return;
      const text = this.adapter.extractText(el);
      if (!text || !this.isValidQuestion(text)) return;

      // 키가 바뀌는 사이트(ChatGPT)만: 새 질문으로 추가하지 않고 기존 항목의 키만 교체
      // 처음 보는 키일 때만 실행되므로 평소 스캔 비용은 늘지 않음
      if (findRenamedKey && this.questionMap.size > 0 && !this.questionMap.has(key)) {
        if (!renderedKeys) renderedKeys = new Set(userMessages.map(m => this.getQuestionKey(m)));
        const candidates = this.questionOrder
          .filter(k => !renderedKeys.has(k))
          .map(k => this.questionMap.get(k))
          .filter(Boolean);
        const oldKey = findRenamedKey(el, text, candidates);
        debugLog('new turn key', { renamed: !!oldKey, map: this.questionMap.size, rendered: userMessages.length });
        // 목록도 다시 만들어야 클릭할 때 바뀐 키로 찾음 (안 하면 다음 변화 전까지 이동 실패)
        if (oldKey) {
          this.renameQuestionKey(oldKey, key);
          changed = true;
        }
      }

      const prev = this.questionMap.get(key);
      if (!prev || prev.text !== text) changed = true;

      let y = prev ? prev.y : null;
      // fromBottom: 대화 끝에서부터의 거리 (positionFromBottom 사이트에서 이동 위치로 사용)
      let fromBottom = prev ? prev.fromBottom : null;
      if (measure) {
        scroller = this.findScroller(el);
        y = this.getScrollY(el, scroller);
        fromBottom = scroller.scrollHeight - y;
      }
      this.questionMap.set(key, { key, text, y, fromBottom, element: el });

      // 앞에서 처리한 질문 바로 뒤에 오도록 순서 병합
      const idx = this.questionOrder.indexOf(key);
      if (idx === -1) {
        this.questionOrder.splice(lastIdx + 1, 0, key);
        lastIdx += 1;
      } else if (idx > lastIdx) {
        lastIdx = idx;
      } else {
        this.questionOrder.splice(idx, 1);
        this.questionOrder.splice(lastIdx, 0, key);
        changed = true;
      }
    });

    return changed;
  }

  // 같은 질문의 키가 바뀐 경우: 목록 위치와 저장 상태를 그대로 두고 키만 교체
  renameQuestionKey(oldKey, newKey) {
    const entry = this.questionMap.get(oldKey);
    this.questionMap.delete(oldKey);
    this.questionMap.set(newKey, { ...entry, key: newKey });
    const idx = this.questionOrder.indexOf(oldKey);
    if (idx !== -1) this.questionOrder[idx] = newKey;
    this.renamedKeys.set(oldKey, newKey);
    this.stars.rename(this.getConversationId(), oldKey, newKey);
  }

  // 키가 여러 번 바뀌었어도 지금 목록에 있는 최신 키로 따라감
  resolveQuestionKey(key) {
    const seen = new Set();
    while (!this.questionMap.has(key) && this.renamedKeys.has(key) && !seen.has(key)) {
      seen.add(key);
      key = this.renamedKeys.get(key);
    }
    return key;
  }

  // 별표를 대화별로 나누는 기준: 주소의 경로 (예: /c/<id>, /chat/<id>, /app/<id>)
  getConversationId() {
    return window.location.pathname;
  }

  // 별표용 질문 키: 턴 키가 있으면 그대로(Claude, ChatGPT), 없으면 텍스트 해시(Gemini)
  getStarKey(question) {
    return question.key || hashText(question.fullText || question.text || '');
  }

  buildKeyedQuestions() {
    this.questions = this.questionOrder
      .map(key => this.questionMap.get(key))
      .filter(Boolean)
      .map((q, i) => ({ ...q, fullText: q.text, index: i + 1 }));
  }

  // 변화가 감지될 때마다 즉시 호출: 잠깐만 렌더되고 빠지는 질문도 놓치지 않도록 키와 텍스트만 기록
  captureRendered() {
    if (!this.isLoadingAll) this.debugDomState('mutation');
    const urlChanged = this.resetIfUrlChanged();
    const userMessages = this.adapter.getUserMessages();
    if (!this.isKeyedMode(userMessages)) return;
    // 기억해 둔 대화로 돌아온 경우 새 질문이 없어도 목록을 바로 교체
    if (this.mergeRendered(userMessages, false) || urlChanged) {
      this.buildKeyedQuestions();
      this.updateQuestionsList();
    }
  }

  mergeKeyedQuestions(userMessages) {
    this.mergeRendered(userMessages, true);
    this.buildKeyedQuestions();
    this.updateQuestionsList();
  }

  // 질문 유효성 검사
  isValidQuestion(text) {
    if (!text || text.length < 2 || text.length > 10000) {
      return false;
    }
    
    const meaningfulText = text.trim().replace(/[\s\n\r\t]/g, '');
    if (meaningfulText.length < 2) {
      return false;
    }
    
    const systemTexts = ['계속', 'continue', '继续', 'continuer', 'continuar', 'fortsetzung'];
    const lowerText = text.toLowerCase().trim();
    
    if (systemTexts.includes(lowerText)) {
      return false;
    }
    
    return true;
  }

  updateQuestionsList() {
    const content = this.shadowRoot.querySelector('.content');

    // 전체 불러오기 버튼은 누적 목록을 쓰는 사이트(Claude, ChatGPT)에서만 표시
    const loadAllBtn = this.shadowRoot.querySelector('.load-all-btn');
    if (loadAllBtn) {
      loadAllBtn.hidden = !this.isKeyedMode();
    }
    this.updateLoadStatus();

    if (this.questions.length === 0) {
      const hasQuestions = this.adapter.hasQuestionElements();
      // 긴 답변만 그려진 위치: 대화는 있는데 질문이 화면 밖에 있음
      const offscreenOnly = !hasQuestions && this.getRenderedTurns().length > 0;
      // 아무것도 없음: 새 대화 / 페이지 로딩 중 / 선택자 고장이 섞여 있어 오류처럼 들리지 않는 문구 사용
      const message = hasQuestions ? '질문을 찾는 중...'
        : offscreenOnly ? '화면에 보이는 질문이 없어요.'
        : '아직 질문이 없어요.';
      if (AICUS_DEBUG) {
        debugLog('empty', { ms: Math.round(performance.now() - (this.navAt || 0)), kind: hasQuestions ? 'searching' : offscreenOnly ? 'offscreen' : 'notfound' });
      }
      this.startEmptyCheck();

      // 고장으로 확정된 대화: 빈 목록 문구 대신 안내 (팝업·배지 없이 목록 자리에만)
      if (this.brokenState && this.brokenState.url === window.location.href) {
        content.innerHTML = `
          <div class="empty-state broken-notice">
            <div>⚠ 이 사이트 화면이 바뀌어<br>질문을 찾지 못하고 있어요.</div>
            <div class="empty-sub">업데이트로 고칠게요. 조금만 기다려 주세요.</div>
            ${['sent', 'duplicate', 'already'].includes(this.brokenState.reportStatus)
              ? '<div class="empty-sub">오류 정보를 개발자에게 보냈어요. 고마워요!</div>' : ''}
          </div>
          ${this.reportConsent === null ? `
          <div class="report-card">
            <div>오류 정보를 보내 주시면 더 빨리 고칠 수 있어요.</div>
            <div class="report-card-sub">질문이나 대화 내용은 보내지 않고,<br>어느 사이트의 어떤 부분이 안 되는지만 보내요.</div>
            <details class="report-card-detail">
              <summary>보내는 항목</summary>
              사이트 이름, 오류 종류, 확장 버전, 질문·답변 개수(0/1/2개 이상),
              질문 위치를 찾는 데 쓰는 페이지 구조 이름(태그·속성·클래스)
              <div class="report-card-note">* 개인정보 등 다른 내용은 절대 보내지 않아요.</div>
            </details>
            <div class="report-card-btns">
              <button class="report-yes">보내기</button>
              <button class="report-no">괜찮아요</button>
            </div>
            <div class="report-card-sub">설정(⚙)에서 언제든 바꿀 수 있어요.</div>
          </div>` : ''}
        `;
        content.querySelector('.report-yes')?.addEventListener('click', () => this.setReportConsent('granted'));
        content.querySelector('.report-no')?.addEventListener('click', () => this.setReportConsent('declined'));
        // 패널이 작으면 안내문·카드가 잘리므로 넘칠 때 스크롤되게 (패널 크기는 바꾸지 않음)
        this.checkScrollNeed();
        content.querySelector('.report-card-detail')?.addEventListener('toggle', () => this.checkScrollNeed());
        return;
      }

      content.innerHTML = `
        <div class="empty-state">
          <div>${message}</div>
          ${offscreenOnly ? '<div class="empty-sub">⇅ 버튼으로 전체 질문을 불러올 수 있어요.</div>' : ''}
        </div>
      `;
      return;
    }

    // 질문이 잡히면 고장 판정 중단·해제
    this.resetEmptyCheck();

    const conv = this.getConversationId();
    const questionsHTML = this.questions.map(question => {
      const starred = this.starsEnabled && this.stars.has(conv, this.getStarKey(question));
      const starBtn = this.starsEnabled
        ? `<button type="button" class="star-btn${starred ? ' on' : ''}" aria-pressed="${starred}" title="${starred ? '별표 해제' : '별표'}">${STAR_ICON}</button>`
        : '';
      return `
      <div class="question-item${this.starsEnabled ? ' with-star' : ''}" data-index="${question.index}" data-full-text="${this.escapeHtml(question.fullText)}">
        ${starBtn}
        <div class="question-text">${this.escapeHtml(question.text.substring(0, 100))}${question.text.length > 100 ? '...' : ''}</div>
      </div>
    `;
    }).join('');

    content.innerHTML = questionsHTML;

    // 이벤트 추가
    content.querySelectorAll('.question-item').forEach(item => {
      // 별: 켜고 끄기만 하고 질문으로 이동하지 않음. 목록 전체를 다시 그리지 않고 이 버튼만 바꿈
      item.querySelector('.star-btn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        const question = this.questions.find(q => q.index === parseInt(item.dataset.index));
        if (!question) return;
        const on = this.stars.toggle(this.getConversationId(), this.getStarKey(question));
        const btn = e.currentTarget;
        btn.classList.toggle('on', on);
        btn.setAttribute('aria-pressed', String(on));
        btn.title = on ? '별표 해제' : '별표';
      });

      item.addEventListener('click', () => {
        const index = parseInt(item.dataset.index);
        const question = this.questions.find(q => q.index === index);
        if (question) {
          this.scrollToQuestion(question);
        }
      });

      item.addEventListener('mouseenter', (e) => this.showPreview(e, item));
      item.addEventListener('mouseleave', () => this.hidePreview());
      item.addEventListener('mousemove', (e) => this.updatePreviewPosition(e));
    });
    
    this.checkScrollNeed();
  }

  createShadowDOM() {
    // 이전 인스턴스나 다른 Aicus 빌드가 남긴 패널 제거
    document.querySelectorAll('#aicus-navigator').forEach(el => el.remove());

    this.container = document.createElement('div');
    this.container.id = 'aicus-navigator';
    this.container.style.cssText = `
      position: fixed;
      top: 80px;
      right: 20px;
      z-index: 10000;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
    `;

    this.shadowRoot = this.container.attachShadow({ mode: 'closed' });
    
    const style = document.createElement('style');
    style.textContent = `
      :host {
        all: initial;
        color-scheme: light;
      }
      
      * {
        box-sizing: border-box;
      }
      
      .navigator {
        width: 320px;
        max-height: 80vh;
        display: flex;
        flex-direction: column;
        background: #ffffff;
        border: 1px solid #e5e5e5;
        border-radius: 12px;
        box-shadow: 0 8px 32px rgba(0, 0, 0, 0.15);
        font-family: inherit;
        font-size: 14px;
        line-height: 1.5;
        color: #333333;
        transition: all 0.3s ease;
        overflow: hidden;
        isolation: isolate;
      }

      .navigator.dark {
        background: #1f1f1f;
        border-color: #404040;
        color: #ffffff;
      }

      .navigator.minimized {
        width: 60px !important;
        height: 60px !important;
        max-height: 60px !important;
        overflow: hidden !important;
      }

      .header {
        display: flex;
        align-items: center;
        padding: 12px 16px;
        background: var(--header-bg);
        border-bottom: 1px solid var(--border-color);
        cursor: move;
        user-select: none;
      }

      .dark .header {
        background: var(--header-bg-dark);
        border-bottom-color: var(--border-color-dark);
      }

      .title {
        flex: 1;
        font-weight: 600;
        font-size: 14px;
        color: #333;
        margin-left: 8px;
        cursor: pointer;
      }

      .dark .title {
        color: #e2e8f0;
      }

      .controls {
        display: flex;
        gap: 4px;
      }

      .control-btn {
        width: 24px;
        height: 24px;
        border: none;
        background: none;
        border-radius: 4px;
        cursor: pointer;
        font-size: 12px;
        transition: background 0.2s ease;
        display: flex;
        align-items: center;
        justify-content: center;
        color: #444;
      }

      .dark .control-btn {
        color: #e2e8f0;
      }

      .control-btn[hidden] {
        display: none;
      }

      .control-btn:disabled {
        opacity: 0.4;
        cursor: progress;
      }

      .control-btn:hover {
        background: rgba(0, 0, 0, 0.1);
      }

      .dark .control-btn:hover {
        background: rgba(255, 255, 255, 0.15);
      }

      .main-icon {
        cursor: pointer !important;
      }

      .header,
      .settings-panel,
      .load-status {
        flex-shrink: 0;
      }

      /* 전체 불러오기 안내/진행 표시 (패널 안에서만 표시, 사이트 화면은 건드리지 않음) */
      .load-status {
        padding: 6px 12px 6px 16px;
        font-size: 11px;
        color: #666;
        background: var(--settings-bg);
        border-bottom: 1px solid var(--border-color);
      }

      .dark .load-status {
        color: #aaa;
        background: var(--settings-bg-dark);
        border-bottom-color: var(--border-color-dark);
      }

      .load-status[hidden],
      .load-status-btn[hidden],
      .load-progress[hidden],
      .navigator.minimized .load-status,
      .navigator.collapsed .load-status {
        display: none;
      }

      .load-status-row {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 2px;
      }

      .load-status-btn {
        border: 1px solid rgba(0, 0, 0, 0.12);
        background: none;
        border-radius: 4px;
        cursor: pointer;
        font-size: 12px;
        padding: 2px 6px;
        color: inherit;
      }

      .load-status-btn:hover {
        background: rgba(0, 0, 0, 0.1);
      }

      .dark .load-status-btn {
        border-color: rgba(255, 255, 255, 0.18);
      }

      .dark .load-status-btn:hover {
        background: rgba(255, 255, 255, 0.15);
      }

      .load-progress {
        height: 3px;
        margin-top: 5px;
        border-radius: 2px;
        background: rgba(0, 0, 0, 0.08);
        overflow: hidden;
      }

      .dark .load-progress {
        background: rgba(255, 255, 255, 0.12);
      }

      .load-progress-bar {
        height: 100%;
        width: 0;
        background: var(--accent-color, #BCBAE6);
        transition: width 0.15s linear;
      }

      /* 목록 영역은 패널 높이에서 헤더/설정을 뺀 나머지를 채움 */
      .content {
        flex: 1 1 auto;
        min-height: 0;
        overflow-y: hidden;
        padding: 8px 0;
      }

      .content.scrollable {
        overflow-y: auto;
      }

      /* 리사이즈 전 기본 크기 (리사이즈 후에는 패널 height만 사용) */
      .navigator:not(.resized) .content {
        max-height: 300px;
      }

      .navigator:not(.resized).show-settings .content {
        max-height: 250px;
      }

      .navigator.collapsed {
        height: auto !important;
      }

      .navigator.collapsed .content {
        display: none;
      }

      .content::-webkit-scrollbar {
        width: 6px;
      }

      .content::-webkit-scrollbar-track {
        background: transparent;
      }

      .content::-webkit-scrollbar-thumb {
        background: rgba(0, 0, 0, 0.2);
        border-radius: 3px;
      }

      .dark .content::-webkit-scrollbar-thumb {
        background: rgba(255, 255, 255, 0.2);
      }

      .question-item {
        display: flex;
        align-items: center;
        gap: 6px;
        padding: 12px 16px;
        border-bottom: 1px solid var(--border-color);
        cursor: pointer;
        transition: all 0.2s ease;
        background: transparent;
      }

      .dark .question-item {
        border-bottom-color: var(--border-color-dark);
      }

      .question-item:hover {
        background: var(--hover-bg);
        transform: translateX(2px);
      }

      .dark .question-item:hover {
        background: var(--hover-bg-dark);
      }

      .question-item.with-star {
        padding-left: 10px;
      }

      /* 헤더 즐겨찾기 버튼: 회색 테두리 = 꺼짐, 파스텔 노랑 = 켜짐 */
      .star-toggle-btn svg {
        fill: transparent;
        stroke: #b4b4bc;
        transition: fill 0.15s ease, stroke 0.15s ease;
      }

      .dark .star-toggle-btn svg {
        stroke: #8b93a1;
      }

      .star-toggle-btn.on svg {
        fill: #ffdf8a;
        stroke: #ffdf8a;
      }

      .dark .star-toggle-btn.on svg {
        fill: #f3d98b;
        stroke: #f3d98b;
      }

      /* 별: 꺼짐 = 아주 연한 회색 테두리만, 켜짐 = 파스텔 노랑 한 가지 색(채움과 테두리 같음) */
      .star-btn {
        flex: none;
        display: flex;
        align-items: center;
        justify-content: center;
        width: 20px;
        height: 20px;
        padding: 0;
        border: none;
        background: none;
        cursor: pointer;
        transition: transform 0.15s ease;
      }

      .star-btn svg {
        fill: transparent;
        stroke: #e4e4e7;
        transition: fill 0.15s ease, stroke 0.15s ease;
      }

      .star-btn:hover {
        transform: scale(1.12);
      }

      .star-btn:hover svg {
        stroke: #cfcfd4;
      }

      .star-btn.on svg,
      .star-btn.on:hover svg {
        fill: #ffdf8a;
        stroke: #ffdf8a;
      }

      .dark .star-btn svg {
        stroke: #474d58;
      }

      .dark .star-btn:hover svg {
        stroke: #6b7280;
      }

      .dark .star-btn.on svg,
      .dark .star-btn.on:hover svg {
        fill: #f3d98b;
        stroke: #f3d98b;
      }

      .question-text {
        flex: 1;
        min-width: 0;
        font-size: 13px;
        line-height: 1.4;
        color: #333;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      .dark .question-text {
        color: #e2e8f0;
      }

      .empty-sub {
        margin-top: 6px;
        font-size: 11px;
        opacity: 0.8;
      }

      .empty-state {
        padding: 32px 16px;
        text-align: center;
        color: #888;
        font-size: 13px;
      }

      .minimized-icon {
        display: none;
        width: 100%;
        height: 100%;
        align-items: center;
        justify-content: center;
        cursor: pointer;
      }

      .navigator.minimized .header,
      .navigator.minimized .content,
      .navigator.minimized .resize-handle,
      .navigator.minimized .settings-panel {
        display: none;
      }

      .navigator.minimized .minimized-icon {
        display: flex;
      }

      .settings-panel {
        display: none;
        padding: 16px;
        padding-bottom: 6px;
        border-bottom: 1px solid var(--border-color);
        background: var(--settings-bg);
      }

      .dark .settings-panel {
        border-bottom-color: var(--border-color-dark);
        background: var(--settings-bg-dark);
      }

      .navigator.show-settings .settings-panel {
        display: block;
      }

      .settings-title {
        font-size: 12px;
        font-weight: 600;
        margin-bottom: 12px;
        color: #333;
      }

      .dark .settings-title {
        color: #e2e8f0;
      }

      /* 오류 정보 설정: 커피 항목처럼 구분선 위, 설명은 마우스를 올렸을 때만 */
      .report-section {
        margin-top: 8px;
        padding: 6px 8px;
        line-height: 1.5;
        border-top: 1px solid var(--border-color);
        border-radius: 4px;
      }

      .dark .report-section {
        border-top-color: var(--border-color-dark);
      }

      .report-section:hover {
        background: var(--hover-bg);
      }

      .dark .report-section:hover {
        background: var(--hover-bg-dark);
      }

      .report-setting {
        display: flex;
        align-items: center;
        gap: 6px;
        font-size: 12px;
        color: #333;
        cursor: pointer;
      }

      .dark .report-setting {
        color: #e2e8f0;
      }

      .report-toggle {
        accent-color: var(--accent-color);
        width: 13px;
        height: 13px;
        margin: 0;
        flex-shrink: 0;
        cursor: pointer;
      }

      /* 꺼짐 상태 테두리만 진한 회색 (켜짐은 기본 모양 유지) */
      .report-toggle:not(:checked) {
        -webkit-appearance: none;
        appearance: none;
        border: 1px solid #c4c4c4;
        border-radius: 3px;
        background: transparent;
      }

      .dark .report-toggle:not(:checked) {
        border-color: #6b7280;
      }

      .report-setting-sub {
        max-height: 0;
        overflow: hidden;
        opacity: 0;
        margin-left: 19px;
        font-size: 10px;
        color: #666;
        transition: all 0.3s ease;
      }

      .dark .report-setting-sub {
        color: #a0a0a0;
      }

      .report-section:hover .report-setting-sub {
        max-height: 40px;
        opacity: 1;
        margin-top: 4px;
      }

      .report-card {
        margin: 0 12px 12px;
        padding: 12px;
        border-radius: 10px;
        border: 1px solid var(--border-color);
        font-size: 12px;
        color: #555;
        text-align: center;
      }

      .dark .report-card {
        border-color: var(--border-color-dark);
        color: #cbd5e1;
      }

      .report-card-sub {
        margin-top: 6px;
        font-size: 11px;
        color: #888;
      }

      .report-card-detail {
        margin-top: 6px;
        font-size: 11px;
        color: #888;
        text-align: left;
      }

      .broken-notice {
        padding: 16px 16px 12px;
      }

      .report-card-note {
        margin-top: 4px;
      }

      .report-card-detail summary {
        cursor: pointer;
        text-align: center;
      }

      .report-card-btns {
        display: flex;
        gap: 8px;
        justify-content: center;
        margin-top: 10px;
      }

      .report-card-btns button {
        padding: 6px 14px;
        border-radius: 8px;
        border: 1px solid var(--accent-color);
        font-size: 12px;
        cursor: pointer;
        background: transparent;
        color: inherit;
      }

      .report-card-btns .report-yes {
        background: var(--accent-color);
        color: #fff;
      }

      .color-palette {
        display: grid;
        grid-template-columns: repeat(6, 1fr);
        gap: 6px;
        margin-bottom: 12px;
      }

      .color-option {
        width: 28px;
        height: 28px;
        border-radius: 50%;
        cursor: pointer;
        border: 2px solid transparent;
        transition: all 0.2s ease;
        position: relative;
      }

      .color-option:hover {
        transform: scale(1.1);
      }

      .color-option.selected {
        border-color: #fff;
        box-shadow: 0 0 0 2px var(--accent-color);
      }

      .color-option.selected::after {
        content: '✓';
        position: absolute;
        top: 50%;
        left: 50%;
        transform: translate(-50%, -50%);
        color: white;
        font-size: 12px;
        font-weight: bold;
        text-shadow: 0 1px 2px rgba(0,0,0,0.5);
      }

      /* 오류 정보 설정 줄(.report-section)과 같은 크기·여백 */
      .coffee-section {
        margin-top: 8px;
        border-top: 1px solid var(--border-color);
        display: flex;
        align-items: center;
        gap: 6px;
        cursor: pointer;
        transition: all 0.2s ease;
        border-radius: 4px;
        padding: 6px 8px;
        font-size: 12px;
        line-height: 1.5;
      }

      .coffee-section:hover {
        background: var(--hover-bg);
      }

      .dark .coffee-section {
        border-top-color: var(--border-color-dark);
      }

      .dark .coffee-section:hover {
        background: var(--hover-bg-dark);
      }

      .coffee-emoji {
        font-size: 12px;
        width: 13px;
        text-align: center;
        flex-shrink: 0;
      }

      /* 평소 "Coffee?", 마우스를 올리면 "개발자에게 커피 한잔 사주기!" */
      .coffee-label,
      .coffee-text {
        font-size: 12px;
        color: #333;
        white-space: nowrap;
        animation: coffee-fade 0.3s ease;
      }

      .dark .coffee-label,
      .dark .coffee-text {
        color: #e2e8f0;
      }

      .coffee-text,
      .coffee-section:hover .coffee-label {
        display: none;
      }

      .coffee-section:hover .coffee-text {
        display: inline;
      }

      @keyframes coffee-fade {
        from { opacity: 0; transform: translateX(-6px); }
        to { opacity: 1; transform: translateX(0); }
      }

      .resize-handle {
        position: absolute;
        bottom: 0;
        right: 0;
        width: 16px;
        height: 16px;
        cursor: nw-resize;
        background: linear-gradient(-45deg, transparent 30%, rgba(0,0,0,0.1) 30%, rgba(0,0,0,0.1) 70%, transparent 70%);
      }

      .dark .resize-handle {
        background: linear-gradient(-45deg, transparent 30%, rgba(255,255,255,0.1) 30%, rgba(255,255,255,0.1) 70%, transparent 70%);
      }
      
      .preview-tooltip {
        position: absolute;
        background: rgba(0, 0, 0, 0.9);
        color: white;
        padding: 12px 16px;
        border-radius: 8px;
        font-size: 12px;
        line-height: 1.4;
        max-width: 300px;
        word-wrap: break-word;
        z-index: 10001;
        pointer-events: none;
        opacity: 0;
        transform: translateY(-5px);
        transition: all 0.2s ease;
        box-shadow: 0 4px 20px rgba(0, 0, 0, 0.3);
        white-space: pre-wrap;
      }

      .preview-tooltip.show {
        opacity: 1;
        transform: translateY(0);
      }

      .dark .preview-tooltip {
        background: rgba(255, 255, 255, 0.95);
        color: #333;
      }
    `;

    this.shadowRoot.appendChild(style);
    document.body.appendChild(this.container);

    this.createNavigatorHTML();
    this.setupEventListeners();
    this.createPreviewTooltip();
    
    setTimeout(() => this.updateContentHeight(), 0);
  }

  createNavigatorHTML() {
    const navigator = document.createElement('div');
    navigator.className = 'navigator';
    if (window.matchMedia('(prefers-color-scheme: dark)').matches) {
      navigator.classList.add('dark');
    }

    navigator.innerHTML = `
      <div class="minimized-icon">
        <svg viewBox="0 0 64 64" width="32" height="32">
          <circle cx="32" cy="32" r="28" fill="none" stroke="currentColor" stroke-width="6"/>
          <path fill="var(--accent-color, #BCBAE6)" d="M32 10l5.5 12.8L50 28.5 37.2 34 32 50 26.8 34 14 28.5l12.5-5.7L32 10z"/>
          <path fill="currentColor" d="M36 20 44 34 28 44z"/>
          <circle cx="32" cy="32" r="3" fill="currentColor"/>
        </svg>
      </div>
      <div class="header">
        <svg class="main-icon" viewBox="0 0 64 64" width="20" height="20" title="최소화/복원">
          <circle cx="32" cy="32" r="28" fill="none" stroke="currentColor" stroke-width="6"/>
          <path fill="var(--accent-color, #BCBAE6)" d="M32 10l5.5 12.8L50 28.5 37.2 34 32 50 26.8 34 14 28.5l12.5-5.7L32 10z"/>
          <path fill="currentColor" d="M36 20 44 34 28 44z"/>
          <circle cx="32" cy="32" r="3" fill="currentColor"/>
        </svg>
        <span class="title">Aicus</span>
        <div class="controls">
          <button class="control-btn star-toggle-btn" title="즐겨찾기 기능을 활성화합니다">${STAR_ICON}</button>
          <button class="control-btn load-all-btn" title="전체 질문 불러오기 (대화를 한 번 훑은 뒤 원래 위치로 돌아옵니다)" hidden>⇅</button>
          <button class="control-btn settings-btn" title="설정">
            <svg width="14" height="14" viewBox="0 0 20 20" fill="currentColor">
              <path d="M10 2.5a1.5 1.5 0 011.5 1.5v.5c.494.227.965.497 1.405.806l.353-.353a1.5 1.5 0 112.122 2.122l-.353.353c.309.44.579.911.806 1.405h.5a1.5 1.5 0 010 3h-.5a7.5 7.5 0 01-.806 1.405l.353.353a1.5 1.5 0 11-2.122 2.122l-.353-.353A7.5 7.5 0 0111.5 15.5v.5a1.5 1.5 0 01-3 0v-.5a7.5 7.5 0 01-1.405-.806l-.353.353a1.5 1.5 0 11-2.122-2.122l.353-.353A7.5 7.5 0 014.167 11.5h-.5a1.5 1.5 0 010-3h.5c.227-.494.497-.965.806-1.405L4.62 6.742a1.5 1.5 0 112.122-2.122l.353.353c.44-.309.911-.579 1.405-.806V4a1.5 1.5 0 011.5-1.5zM10 7a3 3 0 100 6 3 3 0 000-6z"/>
            </svg>
          </button>
          <button class="control-btn collapse-btn" title="접기/펼치기">−</button>
          <button class="control-btn close-btn" title="닫기">×</button>
        </div>
      </div>
      <div class="settings-panel">
        <div class="settings-title">테마 색상</div>
        <div class="color-palette"></div>
        <div class="report-section">
          <label class="report-setting">
            <input type="checkbox" class="report-toggle" disabled>
            <span>오류 정보 개발자에게 보내기</span>
          </label>
          <div class="report-setting-sub">질문을 못 찾을 때만, 질문·대화 내용 없이 오류 정보만 보내요.</div>
        </div>
        <div class="coffee-section">
          <span class="coffee-emoji">☕</span>
          <span class="coffee-label">Coffee?</span>
          <span class="coffee-text">개발자에게 커피 한잔 사주기!</span>
        </div>
      </div>
      <div class="load-status" hidden>
        <div class="load-status-row">
          <span class="load-status-text"></span>
          <button class="load-status-btn" title="전체 질문 불러오기">⇅</button>
          <span class="load-status-after"></span>
        </div>
        <div class="load-progress" hidden><div class="load-progress-bar"></div></div>
      </div>
      <div class="content">
        <div class="empty-state">질문을 찾는 중...</div>
      </div>
      <div class="resize-handle"></div>
    `;

    this.shadowRoot.appendChild(navigator);
    // 팔레트는 색을 고를 때마다 HTML만 다시 그리므로 클릭 리스너는 여기서 한 번만 붙임
    navigator.querySelector('.color-palette').addEventListener('click', (e) => {
      if (e.target.classList.contains('color-option')) {
        this.settings.accentColor = e.target.dataset.color;
        this.saveAccentColor();
        this.applyColorScheme();
        this.updateColorPalette();
      }
    });
    this.updateColorPalette();
    this.applyColorScheme();
    navigator.querySelector('.report-toggle').addEventListener('change', (e) => {
      this.setReportConsent(e.target.checked ? 'granted' : 'declined');
    });
    this.updateReportToggle();

    setTimeout(() => this.updateContentHeight(), 0);
  }

  createPreviewTooltip() {
    this.previewTooltip = document.createElement('div');
    this.previewTooltip.className = 'preview-tooltip';
    this.shadowRoot.appendChild(this.previewTooltip);
  }

  setupEventListeners() {
    const navigator = this.shadowRoot.querySelector('.navigator');
    const header = this.shadowRoot.querySelector('.header');
    const minimizedIcon = this.shadowRoot.querySelector('.minimized-icon');
    const mainIcon = this.shadowRoot.querySelector('.main-icon');
    const title = this.shadowRoot.querySelector('.title');
    const settingsBtn = this.shadowRoot.querySelector('.settings-btn');
    const collapseBtn = this.shadowRoot.querySelector('.collapse-btn');
    const closeBtn = this.shadowRoot.querySelector('.close-btn');
    const resizeHandle = this.shadowRoot.querySelector('.resize-handle');
    const coffeeSection = this.shadowRoot.querySelector('.coffee-section');

    if (coffeeSection) {
      coffeeSection.addEventListener('click', () => this.showDonationModal());
    }

    let isDragging = false;
    let dragMoved = false;
    let startX, startY, startLeft, startTop;

    const startDrag = (e) => {
      if (e.target.closest('.controls') || e.target.closest('.resize-handle') || 
          e.target.closest('.main-icon') || e.target.closest('.title')) return;

      isDragging = true;
      dragMoved = false;
      startX = e.clientX;
      startY = e.clientY;
      const rect = this.container.getBoundingClientRect();
      startLeft = rect.left;
      startTop = rect.top;

      document.addEventListener('mousemove', drag);
      document.addEventListener('mouseup', stopDrag);
      e.preventDefault();
    };

    const drag = (e) => {
      if (!isDragging) return;
      const deltaX = e.clientX - startX;
      const deltaY = e.clientY - startY;
      if (Math.abs(deltaX) > 3 || Math.abs(deltaY) > 3) {
        dragMoved = true;
      }
      const containerWidth = this.isMinimized ? 60 : 320;
      const newLeft = Math.max(0, Math.min(window.innerWidth - containerWidth, startLeft + deltaX));
      const newTop = Math.max(0, Math.min(window.innerHeight - 100, startTop + deltaY));
      this.container.style.left = newLeft + 'px';
      this.container.style.top = newTop + 'px';
      this.container.style.right = 'auto';
    };

    const stopDrag = () => {
      isDragging = false;
      document.removeEventListener('mousemove', drag);
      document.removeEventListener('mouseup', stopDrag);
    };

    header.addEventListener('mousedown', startDrag);

    let isResizing = false;
    let startWidth, startHeight;

    const startResize = (e) => {
      isResizing = true;
      startWidth = navigator.offsetWidth;
      startHeight = navigator.offsetHeight;
      startX = e.clientX;
      startY = e.clientY;
      document.addEventListener('mousemove', resize);
      document.addEventListener('mouseup', stopResize);
      e.preventDefault();
      e.stopPropagation();
    };

    const resize = (e) => {
      if (!isResizing) return;
      const deltaX = e.clientX - startX;
      const deltaY = e.clientY - startY;
      const newWidth = Math.max(250, Math.min(500, startWidth + deltaX));
      const newHeight = Math.max(200, Math.min(window.innerHeight * 0.8, startHeight + deltaY));
      navigator.classList.add('resized');
      navigator.style.width = newWidth + 'px';
      navigator.style.height = newHeight + 'px';
      this.updateContentHeight();
    };

    const stopResize = () => {
      isResizing = false;
      document.removeEventListener('mousemove', resize);
      document.removeEventListener('mouseup', stopResize);
    };

    resizeHandle.addEventListener('mousedown', startResize);

    mainIcon.addEventListener('click', (e) => {
      this.toggleMinimize();
      e.preventDefault();
      e.stopPropagation();
    });

    title.addEventListener('click', (e) => {
      this.toggleMinimize();
      e.preventDefault();
      e.stopPropagation();
    });

    minimizedIcon.addEventListener('click', (e) => {
      if (!dragMoved) {
        this.toggleMinimize();
      }
      e.preventDefault();
    });

    minimizedIcon.addEventListener('mousedown', (e) => {
      isDragging = true;
      dragMoved = false;
      startX = e.clientX;
      startY = e.clientY;
      const rect = this.container.getBoundingClientRect();
      startLeft = rect.left;
      startTop = rect.top;
      document.addEventListener('mousemove', drag);
      document.addEventListener('mouseup', stopDrag);
      e.preventDefault();
    });

    settingsBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.toggleSettings();
    });

    // 즐겨찾기(별표) 기능 켜기/끄기: 끄면 목록에서 별만 숨기고 저장된 별표는 지우지 않음
    const starToggleBtn = this.shadowRoot.querySelector('.star-toggle-btn');
    starToggleBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.starsEnabled = !this.starsEnabled;
      this.saveStarsEnabled();
      this.updateStarToggle();
      this.updateQuestionsList();
    });
    this.updateStarToggle();
    
    collapseBtn.addEventListener('click', () => this.toggleCollapse());

    const loadAllBtn = this.shadowRoot.querySelector('.load-all-btn');
    loadAllBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.loadAllQuestions();
    });
    this.shadowRoot.querySelector('.load-status-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      this.loadAllQuestions();
    });
    closeBtn.addEventListener('click', () => this.hide());
  }

  showPreview(e, item) {
    const fullText = item.dataset.fullText;
    if (!fullText || fullText.length <= 80) return;
    this.previewTooltip.textContent = fullText;
    this.previewTooltip.classList.add('show');
    this.updatePreviewPosition(e);
  }

  hidePreview() {
    this.previewTooltip.classList.remove('show');
  }

  updatePreviewPosition(e) {
    if (!this.previewTooltip.classList.contains('show')) return;
    const rect = this.container.getBoundingClientRect();
    const tooltipRect = this.previewTooltip.getBoundingClientRect();
    let left = e.clientX - rect.left + 10;
    let top = e.clientY - rect.top - tooltipRect.height - 10;
    if (left + tooltipRect.width > rect.width) {
      left = e.clientX - rect.left - tooltipRect.width - 10;
    }
    if (top < 0) {
      top = e.clientY - rect.top + 10;
    }
    this.previewTooltip.style.left = left + 'px';
    this.previewTooltip.style.top = top + 'px';
  }

  // 페이지 CSS에 scroll-behavior: smooth가 있어도 애니메이션 없이 즉시 이동
  jumpScroll(scroller, top) {
    scroller.scrollTo({ top, behavior: 'instant' });
  }

  // 스크롤 영역의 화면상 맨 위 좌표
  getScrollerViewTop(scroller) {
    return scroller === document.scrollingElement ? 0 : scroller.getBoundingClientRect().top;
  }

  // 지금 보고 있는 위치: 화면에 걸쳐 보이는 첫 턴의 키와 화면 안 위치, 그리고 아래에서부터의 거리
  captureScrollOrigin(scroller) {
    const viewTop = this.getScrollerViewTop(scroller);
    const turn = this.getRenderedTurns().find(t => t.getBoundingClientRect().bottom > viewTop);
    return {
      fromBottom: scroller.scrollHeight - scroller.scrollTop,
      key: turn ? turn.getAttribute(TURN_KEY_ATTR) : null,
      offset: turn ? turn.getBoundingClientRect().top - viewTop : 0
    };
  }

  // 아래에서부터의 거리로 먼저 이동한 뒤, 기억한 턴이 그려져 있으면 그 턴 기준으로 정확히 맞춤
  async restoreScrollOrigin(scroller, origin) {
    this.jumpScroll(scroller, scroller.scrollHeight - origin.fromBottom);
    if (!origin.key) return;
    await new Promise(resolve => setTimeout(resolve, 150));
    const turn = [...document.querySelectorAll(`[${TURN_KEY_ATTR}]`)]
      .find(t => t.getAttribute(TURN_KEY_ATTR) === origin.key && this.adapter.isElementVisible(t));
    if (!turn) return;
    const delta = turn.getBoundingClientRect().top - this.getScrollerViewTop(scroller) - origin.offset;
    if (Math.abs(delta) > 1) this.jumpScroll(scroller, scroller.scrollTop + delta);
  }

  // 위쪽 턴이 화면 밖으로 빠졌는지: 대화 영역 맨 위 ~ 첫 번째로 그려진 턴 사이 빈 공간으로 판정
  // 실측(Claude): 전부 그려진 대화 81px, 가상화된 대화 7433~13172px
  // 아래쪽 빈 공간은 쓰지 않음 (ChatGPT는 대화 끝에 큰 여백을 둬 오판하는 것으로 추정)
  hasMissingTurnsAbove() {
    const first = this.getRenderedTurns()[0];
    if (!first) return false;
    const scroller = this.findScroller(first);
    if (!scroller || scroller.scrollHeight <= scroller.clientHeight + 50) return false;
    return this.getScrollY(first, scroller) > scroller.clientHeight * 0.5;
  }

  // 목록 위 안내줄: 불러오는 중 / 중단됨 / 아직 안 불러옴 / (다 불러왔으면 숨김)
  updateLoadStatus() {
    const box = this.shadowRoot.querySelector('.load-status');
    if (!box) return;
    const url = window.location.href;
    const count = this.questions.length;

    // message: ⇅ 버튼 앞 문구, after: 버튼 뒤 문구
    let message = null;
    let after = '';
    if (this.isLoadingAll) {
      message = `전체 질문 불러오는 중… ${count}개 찾음 · 스크롤하면 중단`;
    } else if (!this.isKeyedMode() || this.fullyLoadedUrls.has(url) || !this.isMissingTurnsSeen(url)) {
      message = null;
    } else if (this.loadEndState && this.loadEndState.url === url) {
      message = this.loadEndState.kind === 'cancelled'
        ? `중단됨 · ${count}개 · 다시 하려면`
        : `일부 못 불러옴 · ${count}개 · 다시 하려면`;
      after = '눌러주세요';
    } else {
      message = '전체 질문을 보려면';
      after = '눌러주세요';
    }

    const wasHidden = box.hidden;
    box.hidden = !message;
    if (message) {
      box.querySelector('.load-status-text').textContent = message;
      box.querySelector('.load-status-after').textContent = after;
      box.querySelector('.load-status-btn').hidden = this.isLoadingAll;
      box.querySelector('.load-progress').hidden = !this.isLoadingAll;
    }
    if (wasHidden !== box.hidden) {
      this.checkScrollNeed();
    }
  }

  // 한 번이라도 위쪽 턴이 빠진 것을 본 대화는 전체 불러오기 전까지 안내 유지
  // (스크롤 위치마다 판정이 바뀌어 안내가 떴다 사라졌다 하지 않도록)
  isMissingTurnsSeen(url) {
    if (this.missingTurnsUrls.has(url)) return true;
    // 위쪽이 남았는지 알 수 없는 사이트(ChatGPT): 질문이 있으면 전체 불러오기 전까지 항상 안내
    if (this.adapter.site?.moreAbove === 'untilLoaded') return this.questions.length > 0;
    if (this.hasMissingTurnsAbove()) {
      this.missingTurnsUrls.add(url);
      return true;
    }
    return false;
  }

  setLoadProgress(ratio) {
    const bar = this.shadowRoot.querySelector('.load-progress-bar');
    if (bar) bar.style.width = Math.round(Math.min(1, Math.max(0, ratio)) * 100) + '%';
  }

  // 대화를 맨 위부터 한 화면씩 훑어 화면 밖 질문까지 모은 뒤 원래 위치로 복귀
  // 사용자가 휠/터치/키 입력을 하면 즉시 중단
  async loadAllQuestions() {
    if (this.isLoadingAll) return;
    const first = this.getAnchorElement();
    if (!first) return;
    const scroller = this.findScroller(first);
    // 스크롤할 대화 영역이 없으면(로딩 중 등) 시작하지 않음 → "다 불러옴"으로 잘못 처리되지 않도록
    if (!scroller || scroller.scrollHeight <= scroller.clientHeight + 50) return;

    this.isLoadingAll = true;
    const btn = this.shadowRoot.querySelector('.load-all-btn');
    btn.disabled = true;
    this.setLoadProgress(0);
    this.updateLoadStatus();

    const startUrl = window.location.href;
    // 원래 위치 기억: 불러오는 동안 위쪽에 이전 메시지가 붙으면 "위에서 몇 px"는 어긋나므로
    // 화면 맨 위에 보이던 턴(키 + 화면 안 위치)과 "아래에서 몇 px"로 기억
    const origin = this.captureScrollOrigin(scroller);
    let cancelled = false;
    let cancelReason = null;
    const cancel = (e) => {
      // ChatGPT용으로 직접 보내는 휠 신호(isTrusted=false)는 사용자 입력이 아니므로 무시
      if (!e.isTrusted) return;
      if (!cancelled) cancelReason = e.type;
      cancelled = true;
    };
    // 진단 기록 (AICUS_DEBUG일 때만): 단계별 위치/개수/시간
    const t0 = performance.now();
    const trace = [];
    const coveredOrder = [];
    window.addEventListener('wheel', cancel, { capture: true, passive: true });
    window.addEventListener('touchstart', cancel, { capture: true, passive: true });
    window.addEventListener('keydown', cancel, true);

    const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
    const stillValid = () => !cancelled && window.location.href === startUrl;

    // 고정 시간만 기다리면 처음 여는 긴 대화처럼 그리기가 느릴 때 안 그려진 구간을 지나쳐 질문이 빠짐.
    // 그래서 (a) 화면이 다 그려질 때까지 기다리고 (b) 이전 화면과 이어지는지 대화 턴 키로 확인한다.
    const turnKeys = () => this.getRenderedTurns().map(t => t.getAttribute(TURN_KEY_ATTR));
    const covered = new Set(); // 지금까지 읽은 턴 키
    const collect = () => {
      this.mergeKeyedQuestions(this.adapter.getUserMessages());
      turnKeys().forEach(k => {
        if (!covered.has(k)) coveredOrder.push(k);
        covered.add(k);
      });
    };
    // 지금 그려진 턴 범위를 "읽은 순서 번호"로 표시 (-1 = 아직 안 읽은 턴)
    const snapshot = (extra) => {
      if (!AICUS_DEBUG) return;
      const keys = turnKeys();
      trace.push({
        ms: Math.round(performance.now() - t0),
        top: Math.round(scroller.scrollTop),
        h: scroller.scrollHeight,
        n: keys.length,
        first: keys.length ? coveredOrder.indexOf(keys[0]) : null,
        last: keys.length ? coveredOrder.indexOf(keys[keys.length - 1]) : null,
        cov: covered.size,
        q: this.questions.length,
        ...extra
      });
    };

    // (a) 그려진 턴 목록·질문 수·전체 높이가 40ms 간격으로 두 번 연속 같으면 다 그려진 것으로 봄 (최대 약 1.5초)
    const settle = async (expectChange = false) => {
      const signature = () =>
        turnKeys().join(',') + '|' + this.adapter.getUserMessages().length + '|' + scroller.scrollHeight;
      const s0 = performance.now();
      let prev = signature();
      // 멀리 이동한 직후 Claude는 약 0.2초간 이전 화면을 그대로 둠(실측) → "변화 없음"을 "다 그려짐"으로
      // 오판하지 않도록, 화면이 바뀌어야 하는 이동이면 먼저 바뀔 때까지 기다림 (최대 1.5초)
      if (expectChange) {
        for (let i = 0; i < 38 && stillValid(); i++) {
          await wait(40);
          if (signature() !== prev) break;
        }
        prev = signature();
      }
      let same = 0;
      for (let i = 0; i < 38 && stillValid(); i++) {
        await wait(40);
        const cur = signature();
        if (cur === prev) {
          if (++same >= 2) return Math.round(performance.now() - s0);
        } else {
          same = 0;
          prev = cur;
        }
      }
      return Math.round(performance.now() - s0);
    };

    // (b) 새 화면의 맨 위 턴을 이미 읽었으면 이전 화면과 이어진 것 (사이에 건너뛴 턴 없음)
    const isContinuous = () => {
      const keys = turnKeys();
      return keys.length > 0 && covered.has(keys[0]);
    };

    const atBottom = () => scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2;

    // 1) 맨 위로: 맨 위에서 이전 메시지가 위에 붙으면(높이 증가 또는 위치 밀림) 다시 올라가며
    //    변화가 없을 때까지 반복. 받아오는 방식과 대기 시간은 사이트 설정(SITES.*.topLoad)
    const topLoad = { wheel: false, waitMs: 1000, maxMs: 20000, ...this.adapter.site?.topLoad };
    const goTop = async (pass) => {
      covered.clear();
      const started = Date.now();
      while (stillValid() && Date.now() - started < topLoad.maxMs) {
        const far = scroller.scrollTop > scroller.clientHeight;
        this.jumpScroll(scroller, 0);
        const settleMs = await settle(far);
        // waitMs 동안 변화 감시. 휠 신호는 측정 때처럼 150ms 간격 최대 5번 보내되,
        // 이전 메시지가 붙는 즉시 다음 단계로 넘어감 (휠을 다 보낼 때까지 기다리지 않음)
        const h0 = scroller.scrollHeight;
        const waitStart = Date.now();
        let grew = false;
        let wheels = 0;
        let lastWheel = 0;
        while (stillValid() && Date.now() - waitStart < topLoad.waitMs) {
          if (topLoad.wheel && wheels < 5 && Date.now() - lastWheel >= 150) {
            scroller.dispatchEvent(new WheelEvent('wheel', { deltaY: -120, bubbles: true, cancelable: true }));
            wheels++;
            lastWheel = Date.now();
          }
          await wait(50);
          if (scroller.scrollHeight !== h0 || scroller.scrollTop > 2) { grew = true; break; }
        }
        snapshot({ phase: 'top', pass, settleMs, grew });
        if (!grew) break;
      }
      if (stillValid()) collect();
      snapshot({ phase: 'topDone', pass });
    };

    // 2) 아래로 훑기: 새 화면이 이전에 읽은 턴과 이어지지 않으면 되돌아가 이동 폭을 절반씩 줄여 재시도
    //    반환: 끝까지 이어서 읽었는지
    const walkDown = async (pass) => {
      const fullStep = scroller.clientHeight * 0.9;
      const minStep = scroller.clientHeight * 0.1;
      let gapFound = false;
      for (let i = 0; i < 2000 && stillValid() && !atBottom(); i++) {
        const before = scroller.scrollTop;
        let step = fullStep;
        let continuous = false;
        while (stillValid()) {
          this.jumpScroll(scroller, before + step);
          const settleMs = await settle();
          snapshot({ phase: 'step', pass, step: Math.round(step), settleMs });
          if (isContinuous()) { continuous = true; break; }
          // 그리기가 늦게 끝났을 수 있으니 한 번 더 기다려 확인
          await wait(200);
          snapshot({ phase: 'recheck', pass });
          if (isContinuous()) { continuous = true; break; }
          if (step <= minStep) break;
          step /= 2;
        }
        if (!stillValid()) break;
        if (!continuous) gapFound = true;
        collect();
        this.setLoadProgress((scroller.scrollTop + scroller.clientHeight) / scroller.scrollHeight);
        if (Math.abs(scroller.scrollTop - before) < 1) break; // 더 내려가지 않음
      }
      if (stillValid()) collect();
      return stillValid() && atBottom() && !gapFound;
    };

    let complete = false;
    let passes = 0;

    try {
      // 통신이 느려 이전 메시지가 늦게 붙는 등 이어지지 않은 구간이 남으면 한 번 더 훑음 (최대 2회)
      for (let pass = 1; pass <= 2 && stillValid(); pass++) {
        passes = pass;
        this.setLoadProgress(0);
        await goTop(pass);
        complete = await walkDown(pass);
        if (complete) break;
      }
      if (AICUS_DEBUG) {
        debugLog('loadAll', {
          result: {
            complete, passes, atBottom: atBottom(), cancelled, cancelReason,
            urlChanged: window.location.href !== startUrl,
            top: Math.round(scroller.scrollTop), h: scroller.scrollHeight, ch: scroller.clientHeight,
            cov: covered.size, q: this.questions.length, ms: Math.round(performance.now() - t0)
          },
          trace
        });
      }
    } finally {
      window.removeEventListener('wheel', cancel, { capture: true });
      window.removeEventListener('touchstart', cancel, { capture: true });
      window.removeEventListener('keydown', cancel, true);
      // 안내줄 상태: 다 불러옴 / 사용자가 멈춤 / 두 번 훑어도 이어지지 않는 구간이 남음
      if (complete) {
        this.fullyLoadedUrls.add(startUrl);
        this.loadEndState = null;
      } else if (cancelled) {
        this.loadEndState = { url: startUrl, kind: 'cancelled' };
      } else if (stillValid()) {
        this.loadEndState = { url: startUrl, kind: 'incomplete' };
      }
      if (stillValid()) {
        await this.restoreScrollOrigin(scroller, origin);
      }
      btn.disabled = false;
      this.isLoadingAll = false;
      this.updateLoadStatus();
    }
  }

  // attempt: 맨 아래로 끌려 돌아가 다시 시도하는 횟수 (wheelBeforeJump 사이트만)
  scrollToQuestion(question, attempt = 0) {
    // 키가 없는 사이트(Gemini 등): 기존 방식
    if (!question.key) {
      if (question.element) {
        question.element.scrollIntoView({ behavior: 'smooth', block: 'center' });
        this.highlightElement(question.element);
      }
      return;
    }

    const site = this.adapter.site;
    // 키가 바뀌는 사이트(ChatGPT): 클릭 시점에 바뀐 키를 먼저 반영 (다음 스캔을 기다리면 그동안 이동 실패)
    // 순번이 아니라 키로 다시 찾음: 위에 이전 질문이 붙으면 순번이 밀려 다른 질문을 고름 (실측: 다시 시도 때 idx 2 → 0)
    if (site?.findRenamedKey) {
      this.captureRendered();
      const key = this.resolveQuestionKey(question.key);
      question = this.questions.find(q => q.key === key) || question;
    }
    // 사이트가 화면을 맨 아래에 붙잡아 두는 경우 위로 휠 신호로 풀어 줌 (화면은 움직이지 않음)
    const releasePin = s => {
      if (site?.wheelBeforeJump) s?.dispatchEvent(new WheelEvent('wheel', { deltaY: -120, bubbles: true, cancelable: true }));
    };

    const findLive = () => this.adapter.getUserMessages().find(el => this.getQuestionKey(el) === question.key);

    // smooth: 이미 렌더된 질문으로 갈 때 / instant: 한 화면씩 찾아온 뒤 (애니메이션이 겹쳐 버벅이지 않도록)
    const scrollAndSettle = (el, behavior = 'smooth') => {
      // smoothJumpMaxScreens 사이트: 멀리 있는 질문은 바로 이동 (부드럽게 가는 도중 다시 그려져 끊기지 않도록)
      if (behavior === 'smooth' && site?.smoothJumpMaxScreens) {
        const r = el.getBoundingClientRect();
        const distance = Math.abs(r.top + r.height / 2 - window.innerHeight / 2);
        if (distance > window.innerHeight * site.smoothJumpMaxScreens) behavior = 'instant';
      }
      el.scrollIntoView({ behavior, block: 'center' });
      this.highlightElement(el);
      // 도착한 뒤에도 다시 맨 아래로 끌려가는 경우가 있어(실측) 도착 직후 한 번 더 휠 신호 (추정 대응)
      if (site?.wheelBeforeJump) setTimeout(() => releasePin(this.findScroller(el)), 150);
      // 스크롤 중 위쪽 질문이 다시 렌더되며 높이가 바뀌면 목표에서 벗어날 수 있어 한 번 보정
      setTimeout(() => {
        const live = findLive();
        const s = this.findScroller(live || el);
        const fromBottom = Math.round(s.scrollHeight - s.scrollTop - s.clientHeight);
        debugLog('jump settle', {
          idx: this.questionOrder.indexOf(question.key),
          live: !!live,
          top: live ? Math.round(live.getBoundingClientRect().top) : null,
          fromBottom,
          attempt,
          behavior
        });
        // 맨 아래로 끌려 돌아감: 목표가 안 보이는데 맨 아래에 있음 → 휠 신호부터 다시 시도
        // 끌어내리는 도중에 다시 가면 또 밀려나므로(실측: 한 화면씩 8번 찾음) 잠깐 기다린 뒤 시도
        if (site?.wheelBeforeJump && attempt < 2 && fromBottom < 5) {
          const rect = live?.getBoundingClientRect();
          if (!rect || rect.bottom < 0 || rect.top > window.innerHeight) {
            setTimeout(() => this.scrollToQuestion(question, attempt + 1), 300);
            return;
          }
        }
        if (!live) return;
        // 스크롤이 끝난 뒤의 정확한 위치로 저장값 갱신 (다음 점프가 정확해지도록)
        const stored = this.questionMap.get(question.key);
        if (stored) {
          stored.y = this.getScrollY(live, s);
          stored.fromBottom = s.scrollHeight - stored.y;
        }
        const rect = live.getBoundingClientRect();
        if (rect.top < 0 || rect.bottom > window.innerHeight) {
          live.scrollIntoView({ behavior: 'instant', block: 'center' });
          this.highlightElement(live);
        }
      }, 700);
    };

    const getScroller = () => {
      const anyRendered = this.getAnchorElement();
      return this.scroller && this.scroller.isConnected
        ? this.scroller
        : (anyRendered ? this.findScroller(anyRendered) : null);
    };
    if (site?.wheelBeforeJump) releasePin(getScroller());

    const live = findLive();
    debugLog('jump', {
      idx: this.questionOrder.indexOf(question.key),
      list: this.questionOrder.length,
      live: !!live,
      hasY: question.y != null,
      attempt
    });
    if (live) {
      scrollAndSettle(live);
      return;
    }

    // DOM에서 빠진 질문: 저장된 위치(있으면)로 먼저 이동한 뒤,
    // 지금 렌더된 질문들과 목록 순서를 비교해 위/아래로 한 화면씩 이동하며 다시 찾기
    const scroller = getScroller();
    if (!scroller) return;

    const targetIdx = this.questionOrder.indexOf(question.key);
    // positionFromBottom 사이트: 위쪽 턴을 빼고 다시 그려 위에서부터의 위치가 바뀌므로 끝에서부터의 거리로 이동
    const pos = site?.positionFromBottom ? (this.questionMap.get(question.key) || question) : question;
    const targetY = site?.positionFromBottom && pos.fromBottom != null
      ? scroller.scrollHeight - pos.fromBottom
      : pos.y;
    debugLog('jump target', { height: Math.round(scroller.scrollHeight), y: pos.y, targetY: targetY != null ? Math.round(targetY) : null });
    if (targetY != null) {
      this.jumpScroll(scroller, Math.max(0, targetY - scroller.clientHeight / 2));
    }

    // 대화 전체를 한쪽 끝에서 반대쪽 끝까지 훑을 수 있는 횟수 (긴 답변이 많아도 중간에 멈추지 않도록)
    const stepSize = scroller.clientHeight * 0.8;
    const maxTries = Math.ceil(scroller.scrollHeight / stepSize) + 5;

    let tries = 0;
    const step = () => {
      const el = findLive();
      if (el) {
        scrollAndSettle(el, 'instant');
        return;
      }
      if (++tries > maxTries) {
        debugLog('jump gave up', { idx: targetIdx, tries });
        return;
      }

      // 렌더된 질문 중 목록에서 가장 앞선 것 기준으로 방향 결정
      // (Claude는 마지막 질문을 항상 렌더해 두므로 최댓값이 아니라 최솟값을 기준으로 삼는다)
      const renderedIdx = this.adapter.getUserMessages()
        .map(m => this.questionOrder.indexOf(this.getQuestionKey(m)))
        .filter(i => i >= 0);
      const minIdx = renderedIdx.length ? Math.min(...renderedIdx) : -1;
      const dir = minIdx === -1 || targetIdx < minIdx ? -1 : 1;
      debugLog('jump step', { tries, target: targetIdx, minIdx, dir });
      releasePin(scroller);
      this.jumpScroll(scroller, scroller.scrollTop + dir * stepSize);
      setTimeout(step, 150);
    };
    setTimeout(step, 150);
  }

  highlightElement(element) {
    document.querySelectorAll('.aicus-highlight').forEach(el => {
      el.classList.remove('aicus-highlight');
    });
    element.classList.add('aicus-highlight');
    if (!document.getElementById('aicus-highlight-style')) {
      const style = document.createElement('style');
      style.id = 'aicus-highlight-style';
      style.textContent = `
        .aicus-highlight {
          background: rgba(255, 235, 59, 0.3) !important;
          border-radius: 4px !important;
          transition: background 0.5s ease !important;
        }
      `;
      document.head.appendChild(style);
    }
    setTimeout(() => {
      element.classList.remove('aicus-highlight');
    }, 3000);
  }

  toggleCollapse() {
    this.isCollapsed = !this.isCollapsed;
    const navigator = this.shadowRoot.querySelector('.navigator');
    const collapseBtn = this.shadowRoot.querySelector('.collapse-btn');
    if (this.isCollapsed) {
      navigator.classList.add('collapsed');
      collapseBtn.textContent = '+';
      collapseBtn.title = '펼치기';
    } else {
      navigator.classList.remove('collapsed');
      collapseBtn.textContent = '−';
      collapseBtn.title = '접기';
    }
  }

  toggleMinimize() {
    this.isMinimized = !this.isMinimized;
    const navigator = this.shadowRoot.querySelector('.navigator');
    if (this.isMinimized) {
      this.savedStyles = {
        width: navigator.style.width,
        height: navigator.style.height
      };
      navigator.classList.add('minimized');
      this.container.style.width = '60px';
      this.container.style.height = '60px';
      const currentRight = parseInt(this.container.style.right) || 20;
      this.container.style.right = currentRight + 'px';
      this.container.style.left = 'auto';
      this.showSettings = false;
      navigator.classList.remove('show-settings');
      this.hidePreview();
    } else {
      navigator.classList.remove('minimized');
      this.container.style.width = 'auto';
      this.container.style.height = 'auto';
      const currentRight = parseInt(this.container.style.right) || 20;
      this.container.style.right = currentRight + 'px';
      this.container.style.left = 'auto';
      if (this.savedStyles) {
        navigator.style.width = this.savedStyles.width || '320px';
        navigator.style.height = this.savedStyles.height || '';
        setTimeout(() => this.updateContentHeight(), 0);
      }
    }
  }

  toggleSettings() {
    this.showSettings = !this.showSettings;
    const navigator = this.shadowRoot.querySelector('.navigator');
    if (this.showSettings) {
      navigator.classList.add('show-settings');
    } else {
      navigator.classList.remove('show-settings');
    }
    setTimeout(() => this.updateContentHeight(), 0);
  }

  // 목록 높이는 CSS(flex)가 정하므로 여기서는 스크롤 필요 여부만 다시 판정
  updateContentHeight() {
    this.checkScrollNeed();
  }

  checkScrollNeed() {
    const content = this.shadowRoot.querySelector('.content');
    if (!content) return;
    setTimeout(() => {
      if (content.scrollHeight > content.clientHeight + 1) {
        content.classList.add('scrollable');
      } else {
        content.classList.remove('scrollable');
      }
    }, 0);
  }

  // 저장소 접근이 막힌 환경(오류 발생)이면 기본색을 쓰고 이후 저장도 하지 않음
  // 팔레트에 있는 색만 받아들여, 값이 깨졌거나 바뀌어 있으면 무시
  restoreAccentColor() {
    this.accentStorageOk = false;
    try {
      const saved = localStorage.getItem('aicusAccentColor');
      this.accentStorageOk = true;
      if (saved && this.colorPalette.some(c => c.color === saved)) {
        this.settings.accentColor = saved;
      }
    } catch (e) {
      // 기본색 유지
    }
  }

  saveAccentColor() {
    if (!this.accentStorageOk) return;
    try {
      localStorage.setItem('aicusAccentColor', this.settings.accentColor);
    } catch (e) {
      // 저장 실패(용량 초과 등): 이번 화면에서만 적용
    }
  }

  // ----- 오류 정보 보내기 동의 -----
  // 확장 service worker와 메시지 (확장을 새로고침해 연결이 끊긴 탭 등 실패하면 null)
  async sendToBackground(msg) {
    try {
      const res = await chrome.runtime.sendMessage(msg);
      return res && res.ok ? res : null;
    } catch (e) {
      return null;
    }
  }

  async loadReportConsent() {
    const res = await this.sendToBackground({ type: 'aicus:getConsent' });
    // 못 읽으면 undefined 유지 → 동의 카드를 띄우지 않음
    if (res) this.reportConsent = res.consent;
    this.updateReportToggle();
    if (this.brokenState) this.updateQuestionsList();
    this.maybeSendReport();
  }

  async setReportConsent(value) {
    const res = await this.sendToBackground({ type: 'aicus:setConsent', value });
    if (res) this.reportConsent = res.consent;
    debugLog('consent', { value, saved: !!res });
    this.updateReportToggle();
    if (this.brokenState) this.updateQuestionsList();
    this.maybeSendReport();
  }

  // 동의했고 이 대화에서 고장이 확정됐으면 한 번만 보고 (보낼지 최종 판단과 하루 1번 제한은 background에서)
  async maybeSendReport() {
    const broken = this.brokenState;
    if (!broken || broken.reportStatus || this.reportConsent !== 'granted') return;
    if (broken.url !== window.location.href) return;
    const site = this.adapter.site;
    const s = broken.state;
    const report = {
      site: this.adapter.siteId,
      kind: broken.kind,
      selectorVersion: site.selectorVersion,
      counts: {
        raw: countBucket(s.raw),
        visible: countBucket(s.visible),
        valid: countBucket(s.valid),
        turns: countBucket(s.turns),
        answers: countBucket(s.answers)
      },
      candidates: broken.candidates || [],
      hints: broken.hints || undefined
    };
    if (this.adapter.siteId === 'gemini') report.geminiRoot = !!document.querySelector('main');
    broken.reportStatus = 'pending';
    const res = await this.sendToBackground({ type: 'aicus:report', report });
    const status = res ? res.status : 'failed';
    debugLog('report', { status });
    // 보냄/이미 보냄만 기록. 실패·동의 없음은 비워 두어 다음 동의 변경 때 다시 시도
    broken.reportStatus = ['sent', 'duplicate', 'already'].includes(status) ? status : null;
    if (this.brokenState === broken) this.updateQuestionsList();
  }

  updateReportToggle() {
    const toggle = this.shadowRoot?.querySelector('.report-toggle');
    if (!toggle) return;
    toggle.checked = this.reportConsent === 'granted';
    toggle.disabled = this.reportConsent === undefined;
  }

  restoreStarsEnabled() {
    try {
      this.starsEnabled = localStorage.getItem('aicusStarsEnabled') === '1';
    } catch (e) {
      // 기본값(꺼짐) 유지
    }
  }

  saveStarsEnabled() {
    try {
      if (this.starsEnabled) localStorage.setItem('aicusStarsEnabled', '1');
      else localStorage.removeItem('aicusStarsEnabled');
    } catch (e) {
      // 저장 실패: 이번 화면에서만 적용
    }
  }

  // 헤더의 별 버튼: 노랑 = 즐겨찾기 켜짐, 회색 = 꺼짐
  updateStarToggle() {
    const btn = this.shadowRoot.querySelector('.star-toggle-btn');
    if (!btn) return;
    btn.classList.toggle('on', this.starsEnabled);
    btn.setAttribute('aria-pressed', String(this.starsEnabled));
    btn.title = this.starsEnabled
      ? '즐겨찾기 기능을 끕니다 (표시한 별표는 지워지지 않아요)'
      : '즐겨찾기 기능을 활성화합니다';
  }

  updateColorPalette() {
    const colorPalette = this.shadowRoot.querySelector('.color-palette');
    colorPalette.innerHTML = this.colorPalette.map(color => `
      <div class="color-option ${color.color === this.settings.accentColor ? 'selected' : ''}" 
           style="background-color: ${color.color};" 
           data-color="${color.color}"
           title="${color.name}">
      </div>
    `).join('');
  }

  applyColorScheme() {
    const navigator = this.shadowRoot.querySelector('.navigator');
    navigator.style.setProperty('--accent-color', this.settings.accentColor);
    const accentRgb = this.hexToRgb(this.settings.accentColor);
    const headerBg = this.blendWithWhite(accentRgb, 0.10);
    const borderColor = this.blendWithWhite(accentRgb, 0.15);
    const settingsBg = this.blendWithWhite(accentRgb, 0.08);
    const hoverBg = this.blendWithWhite(accentRgb, 0.25);
    const headerBgDark = this.blendWithBlack(accentRgb, 0.2);
    const borderColorDark = this.blendWithBlack(accentRgb, 0.3);
    const settingsBgDark = this.blendWithBlack(accentRgb, 0.15);
    const hoverBgDark = this.blendWithBlack(accentRgb, 0.3);
    navigator.style.setProperty('--header-bg', headerBg);
    navigator.style.setProperty('--border-color', borderColor);
    navigator.style.setProperty('--settings-bg', settingsBg);
    navigator.style.setProperty('--hover-bg', hoverBg);
    navigator.style.setProperty('--header-bg-dark', headerBgDark);
    navigator.style.setProperty('--border-color-dark', borderColorDark);
    navigator.style.setProperty('--settings-bg-dark', settingsBgDark);
    navigator.style.setProperty('--hover-bg-dark', hoverBgDark);
    this.updateTheme();
  }

  updateTheme() {
    const navigator = this.shadowRoot.querySelector('.navigator');
    const isDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    if (isDark) {
      navigator.classList.add('dark');
    } else {
      navigator.classList.remove('dark');
    }
  }

  blendWithWhite(rgb, alpha) {
    const r = Math.round(rgb.r * alpha + 255 * (1 - alpha));
    const g = Math.round(rgb.g * alpha + 255 * (1 - alpha));
    const b = Math.round(rgb.b * alpha + 255 * (1 - alpha));
    return `rgb(${r}, ${g}, ${b})`;
  }

  blendWithBlack(rgb, alpha) {
    const r = Math.round(rgb.r * alpha);
    const g = Math.round(rgb.g * alpha);
    const b = Math.round(rgb.b * alpha);
    return `rgb(${r}, ${g}, ${b})`;
  }

  hexToRgb(hex) {
    const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
    return result ? {
      r: parseInt(result[1], 16),
      g: parseInt(result[2], 16),
      b: parseInt(result[3], 16)
    } : { r: 188, g: 186, b: 230 };
  }

createDonationModal() {
    const existingModal = document.getElementById('aicus-donation-modal');
    if (existingModal) {
      existingModal.remove();
    }
    const modal = document.createElement('div');
    modal.id = 'aicus-donation-modal';
    modal.style.cssText = `position: fixed;top: 0;left: 0;width: 100vw;height: 100vh;background: rgba(0, 0, 0, 0.6);display: none;justify-content: center;align-items: center;z-index: 999999;backdrop-filter: blur(4px);font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;`;
    modal.innerHTML = `<div id="modal-content" style="background: white;border-radius: 16px;padding: 24px;max-width: 320px;width: 90%;text-align: center;box-shadow: 0 20px 60px rgba(0, 0, 0, 0.3);transform: scale(0.9);transition: transform 0.2s ease;position: relative;"><button class="close-modal-btn" style="position: absolute;top: 16px;right: 16px;width: 24px;height: 24px;border: none;background: none;cursor: pointer;font-size: 18px;color: #999;">×</button><div style="font-size: 18px; font-weight: 600; margin-bottom: 8px; color: #333;">프로그램이 유용했다면<br>개발자를 응원해주세요!</div><div style="font-size: 14px; color: #666; margin-bottom: 20px;">QR코드를 스캔해서 후원할 수 있어요</div><div style="display: flex; gap: 8px; margin-bottom: 20px; justify-content: center;"><button class="korean-btn" style="padding: 8px 16px;border: 2px solid #BCBAE6;border-radius: 8px;font-size: 12px;font-weight: 500;cursor: pointer;background: #BCBAE6;color: white;transition: all 0.2s ease;">Korean</button><button class="international-btn" style="padding: 8px 16px;border: 2px solid #BCBAE6;border-radius: 8px;font-size: 12px;font-weight: 500;cursor: pointer;background: white;color: #BCBAE6;transition: all 0.2s ease;">International</button></div><div style="width: 160px;height: 160px;margin: 0 auto 20px auto;border-radius: 12px;overflow: hidden;box-shadow: 0 4px 20px rgba(0, 0, 0, 0.15);background: #f0f0f0;display: flex;align-items: center;justify-content: center;color: #666;font-size: 12px;"><img class="qr-image" src="${chrome.runtime ? chrome.runtime.getURL('docs/daram-qr.png') : 'docs/daram-qr.png'}" alt="후원 QR코드" style="width: 100%; height: 100%; object-fit: cover;"><span class="qr-fallback" style="display: none;">QR 코드를 불러올 수 없습니다</span></div><div style="display: flex; gap: 12px; margin-top: 20px;"><button class="feedback-btn" style="flex: 1;padding: 10px 16px;border: none;border-radius: 8px;font-size: 13px;font-weight: 500;cursor: pointer;background: #f0f0f0;color: #333;transition: all 0.2s ease;">피드백 보내주기</button><button class="close-btn" style="flex: 1;padding: 10px 16px;border: none;border-radius: 8px;font-size: 13px;font-weight: 500;cursor: pointer;background: #BCBAE6;color: white;transition: all 0.2s ease;">닫기</button></div></div>`;
    document.body.appendChild(modal);
    
    const koreanBtn = modal.querySelector('.korean-btn');
    const internationalBtn = modal.querySelector('.international-btn');
    const qrImage = modal.querySelector('.qr-image');
    // 모달은 페이지 DOM에 붙으므로 인라인 onerror는 페이지 CSP에 막힘 → 리스너로 처리
    const qrFallback = modal.querySelector('.qr-fallback');
    qrImage.addEventListener('error', () => {
      qrImage.style.display = 'none';
      qrFallback.style.display = 'block';
    });
    qrImage.addEventListener('load', () => {
      qrImage.style.display = 'block';
      qrFallback.style.display = 'none';
    });
    const closeModalBtn = modal.querySelector('.close-modal-btn');
    const feedbackBtn = modal.querySelector('.feedback-btn');
    const closeBtnMain = modal.querySelector('.close-btn');
    
    koreanBtn.addEventListener('click', () => {
      koreanBtn.style.background = '#BCBAE6';
      koreanBtn.style.color = 'white';
      koreanBtn.style.borderColor = '#BCBAE6';
      internationalBtn.style.background = 'white';
      internationalBtn.style.color = '#BCBAE6';
      internationalBtn.style.borderColor = '#BCBAE6';
      qrImage.src = chrome.runtime ? chrome.runtime.getURL('docs/daram-qr.png') : 'docs/daram-qr.png';
      qrImage.alt = '토스 후원 QR코드';
    });
    
    internationalBtn.addEventListener('click', () => {
      internationalBtn.style.background = '#BCBAE6';
      internationalBtn.style.color = 'white';
      internationalBtn.style.borderColor = '#BCBAE6';
      koreanBtn.style.background = 'white';
      koreanBtn.style.color = '#BCBAE6';
      koreanBtn.style.borderColor = '#BCBAE6';
      qrImage.src = chrome.runtime ? chrome.runtime.getURL('docs/coffee-qr.png') : 'docs/coffee-qr.png';
      qrImage.alt = 'Buy Me a Coffee QR코드';
    });
    
    closeModalBtn.addEventListener('click', () => this.hideDonationModal());
    closeBtnMain.addEventListener('click', () => this.hideDonationModal());
    feedbackBtn.addEventListener('click', () => this.sendFeedback());
    
    modal.addEventListener('click', (e) => {
      if (e.target === modal) {
        this.hideDonationModal();
      }
    });
    
    this.donationModal = modal;
  }

  showDonationModal() {
    if (!this.donationModal) {
      this.createDonationModal();
    }
    this.donationModal.style.display = 'flex';
    setTimeout(() => {
      const content = this.donationModal.querySelector('#modal-content');
      if (content) {
        content.style.transform = 'scale(1)';
      }
    }, 10);
  }

  hideDonationModal() {
    if (this.donationModal) {
      const content = this.donationModal.querySelector('#modal-content');
      if (content) {
        content.style.transform = 'scale(0.9)';
      }
      setTimeout(() => {
        this.donationModal.style.display = 'none';
      }, 200);
    }
  }

  sendFeedback() {
    const subject = encodeURIComponent('Aicus 확장 프로그램 피드백');
    const body = encodeURIComponent('안녕하세요!\n\nAicus 확장 프로그램에 대한 피드백을 보내드립니다.\n\n피드백 내용:\n- \n\n감사합니다!');
    const mailtoLink = `mailto:pikiforyou@gmail.com?subject=${subject}&body=${body}`;
    window.open(mailtoLink);
    this.hideDonationModal();
  }

  show() {
    if (this.container) {
      this.container.style.display = 'block';
      this.isVisible = true;
    }
  }

  hide() {
    if (this.container) {
      this.container.style.display = 'none';
      this.isVisible = false;
      this.hidePreview();
    }
  }

  // 텍스트 노드와 속성값(data-full-text="...") 양쪽에 안전하도록 따옴표까지 이스케이프
  escapeHtml(text) {
    return String(text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  destroy() {
    this.resetEmptyCheck();
    if (this.observer) {
      this.observer.stop();
    }
    if (this.container) {
      this.container.remove();
    }
    if (this.donationModal) {
      this.donationModal.remove();
    }
    debugLog('destroyed');
  }
}

// 확장 프로그램 초기화
(() => {
  // 최상위 프레임에서만 패널 생성 (iframe에 주입되는 경우 대비)
  if (window.top !== window) return;

  let aicusNavigator = null;

  function initAicus() {
    if (aicusNavigator) {
      aicusNavigator.destroy();
    }
    aicusNavigator = new AicusNavigator();
    debugLog('initialized');
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initAicus);
  } else {
    initAicus();
  }

  window.addEventListener('beforeunload', () => {
    if (aicusNavigator) {
      aicusNavigator.destroy();
    }
  });
})();
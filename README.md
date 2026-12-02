# Aicus - Chat Navigator

<img src="icons/icon-128.png" width="96" align="right" alt="Aicus Logo" />

**한국어** | [English](#english)

![Aicus](assets/readme/ko/promo-marquee.png)

**Aicus**는 ChatGPT, Claude, Gemini 대화창 옆에 **내가 한 질문만** 모아 보여주고,
클릭 한 번으로 그 질문 위치로 이동할 수 있게 해주는 Chrome 확장 프로그램입니다.

[**Chrome 웹스토어에서 설치하기**](https://chromewebstore.google.com/detail/ndjlfdeoiagafmfbbbfhjoejdlcmhpdl)

---

## 주요 기능

### 1. 긴 대화 속 내 질문만 한눈에
대화창 옆에 내가 한 질문 목록을 띄워 줍니다. 답변 사이에 묻힌 질문을 스크롤로 찾을 필요가 없어요.

![대표 화면](assets/readme/ko/1-hero.png)

### 2. 질문을 누르면 그 자리로 바로
목록에서 질문을 누르면 대화가 그 위치로 이동하고, 해당 질문이 잠깐 강조됩니다.

![원클릭 이동](assets/readme/ko/2-jump.png)

### 3. 아주 긴 대화도 ⇅ 한 번이면 전부
Claude·ChatGPT는 긴 대화에서 화면 밖 메시지를 숨겨 둡니다. ⇅를 누르면 처음부터 끝까지 훑어 모든 질문을 모읍니다.
- 진행 막대로 얼마나 왔는지 표시
- 스크롤하면 언제든 바로 중단
- 끝나면 보던 위치로 그대로 복귀

![전체 질문 불러오기](assets/readme/ko/3-loadall.png)

### 4. 중요한 질문엔 별표
헤더의 ☆를 누르면 즐겨찾기가 켜지고, 질문마다 별을 달 수 있어요. 새로고침하거나 다음에 와도 그대로 남아 있습니다.
- 기본은 꺼짐: 켜기 전에는 원래 목록 그대로
- 꺼도 달아 둔 별은 지워지지 않아요

### 5. 내 취향대로
- 18가지 테마 색상 (고른 색은 다음 방문에도 기억)
- 드래그로 위치, 모서리로 크기 조절
- 필요 없을 땐 작은 아이콘으로 접기
- 다크 모드 지원

![테마 색상](assets/readme/ko/4-custom.png)

### 6. ChatGPT · Claude · Gemini 모두 지원
설치만 하면 각 사이트에서 자동으로 나타납니다.

![지원 사이트](assets/readme/ko/5-sites.png)

---

## 설치 방법

### Chrome 웹스토어
- [Aicus - Chrome 웹스토어](https://chromewebstore.google.com/detail/ndjlfdeoiagafmfbbbfhjoejdlcmhpdl)

### 개발 모드로 직접 설치
1. 이 저장소를 내려받거나 ZIP으로 받아 압축 해제
2. `chrome://extensions` 접속
3. **개발자 모드** ON → **압축해제된 확장 프로그램 로드** → 이 폴더 선택
4. ChatGPT / Claude / Gemini 페이지에서 동작 확인

---

## 폴더 구조
```
aicus-extension/
├─ manifest.json      # MV3 설정 (권한: activeTab)
├─ content.js         # 질문 수집, 패널 UI, 전체 질문 불러오기
├─ background.js      # 오류 정보 보내기 동의 저장과 전송 (동의한 경우만)
├─ popup.html / .js   # 툴바 팝업
├─ icons/             # 확장 아이콘
├─ docs/              # 후원 QR 이미지 (확장에 포함)
├─ assets/readme/     # README용 이미지 (확장에 포함되지 않음)
└─ assets/icon/       # 아이콘 원본 SVG와 생성 스크립트 (확장에 포함되지 않음)
```

---

## 개발 관련
- Manifest V3, 빌드 도구 없는 순수 JavaScript
- 사이트별 선택자와 사이트마다 다른 동작은 `content.js` 맨 위 `SITES` 설정에 모여 있습니다 (한 사이트 수정이 다른 사이트에 영향 없음)
- 진단 로그: 사이트 콘솔에서 `localStorage.aicusDebug = '1'` 입력 후 새로고침 (개수·시간만 기록, 대화 내용은 기록하지 않음)

---

## 개인정보 & 데이터 처리
- 이 확장 프로그램은 **사용자 데이터를 수집하지 않습니다.**
- 질문 목록은 브라우저 메모리 안에서만 처리되며, **질문·대화 내용은 외부로 보내지 않습니다.**
- **오류 정보 보내기 (동의한 경우에만)**: 사이트 화면이 바뀌어 질문을 못 찾는 등 오류 제출이 필요할 때, 사용자가 동의한 경우에만 오류 정보를 개발자에게 보냅니다. 받은 정보는 고치는 데만 쓰고 확인 후 즉시 삭제합니다.
  - 보내는 항목: 사이트 이름, 오류 종류, 확장 버전, 개수(0/1/2개 이상), 페이지 구조 이름(태그·속성·클래스)
  - 질문·대화 내용, 대화 주소, 계정 정보는 보내지 않습니다.
  - 경로: Cloudflare Workers → Resend(메일 발송) → 개발자 메일. 서버에는 중복 방지 표시만 2일간 남고, IP는 저장하지 않습니다.
  - 끄기: 패널 설정(⚙)에서 "오류 정보 개발자에게 보내기" 체크 해제
- 해당 사이트의 브라우저 저장소(localStorage)에는 아래 설정만 저장됩니다.
  - 고른 테마 색상, 즐겨찾기 켜짐/꺼짐
  - 별표: 대화 주소 경로와 질문 식별자(ID 또는 짧은 해시)만 저장하며, **질문 내용은 저장하지 않습니다.**
- 저장된 값은 내 브라우저에만 있고, 사이트 데이터를 지우면 함께 사라집니다.
- 자세한 내용: [개인정보처리방침](privacy-policy.md)

---

## 라이선스
무단 상업배포, 이용을 금합니다. 개인사용자는 언제나 ✨무료✨!!
*수정, 건의요청, PR, 기능개선은 언제나 환영합니다*

문의 : pikiforyou@gmail.com

---

<a id="english"></a>

# English

![Aicus](assets/readme/en/promo-marquee.png)

**Aicus** is a Chrome extension that collects **only your questions** next to ChatGPT, Claude and Gemini chats,
and jumps to any of them in one click.

[**Install from the Chrome Web Store**](https://chromewebstore.google.com/detail/ndjlfdeoiagafmfbbbfhjoejdlcmhpdl)

## Features

### 1. All your questions in long AI chats
A floating list of everything you asked, right next to the chat.

![Overview](assets/readme/en/1-hero.png)

### 2. Click a question, land right there
The chat jumps to the question and briefly highlights it.

![One-click jump](assets/readme/en/2-jump.png)

### 3. Even huge chats, one tap on ⇅
Claude and ChatGPT hide off-screen messages in long chats. Tap ⇅ to scan from top to bottom and collect every question.
- Progress bar shows how far it got
- Scroll anytime to stop
- Returns to where you were

![Load all questions](assets/readme/en/3-loadall.png)

### 4. Star the questions that matter
Tap ☆ in the header to turn on favorites, then star any question. Stars stay after a reload or your next visit.
- Off by default: the list looks exactly as before until you turn it on
- Turning it off keeps your stars

### 5. Make it yours
- 18 theme colors (remembered for next time)
- Drag to move, resize from the corner
- Collapse to a small icon when not needed
- Dark mode support

![Theme colors](assets/readme/en/4-custom.png)

### 6. Works on ChatGPT · Claude · Gemini

![Supported sites](assets/readme/en/5-sites.png)

## Privacy
- Aicus **does not collect any user data**, and **your questions and chats never leave your browser.**
- **Error report (only with your consent)**: when an error needs to be reported, such as a site change that stops Aicus from finding your questions, error information is sent to the developer only if you agree. It is used only for the fix and deleted right after review.
  - Sent: site name, error type, extension version, counts (0/1/2+), page structure names (tags, attributes, classes)
  - Never sent: question or chat text, conversation URLs, account details
  - Path: Cloudflare Workers → Resend (email) → developer. The server keeps only a duplicate-check marker for 2 days; IPs are not stored.
  - Turn off: uncheck "오류 정보 개발자에게 보내기" in the panel settings (⚙)
- Only these settings are saved in the site's browser storage (localStorage):
  - your theme color and whether favorites are on
  - stars: the conversation path and a question identifier (ID or short hash) only — **question text is never stored**
- Saved values stay in your browser and are removed when you clear the site's data.
- Details: [Privacy Policy](privacy-policy.md)

## Contact
pikiforyou@gmail.com

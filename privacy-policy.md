# Aicus 개인정보처리방침

## 데이터 수집
- Aicus는 사용자의 개인정보를 수집하지 않습니다.
- 질문 목록 만들기 등 모든 기능은 사용자의 로컬 브라우저에서 처리됩니다.
- 질문이나 대화 내용은 외부로 전송되지 않습니다.
- 오류 제출 등 필요한 경우에는 사용자가 동의한 경우에만 아래 "오류 정보 보내기" 항목의 정보가 전송됩니다.

## 데이터 사용
- 웹페이지의 DOM 요소만 읽어서 질문 목록을 생성합니다.
- 사용자가 입력한 내용은 외부로 전송되지 않습니다.

## 오류 정보 보내기 (동의한 경우에만)
사이트 화면이 바뀌어 Aicus가 질문을 찾지 못할 때, 원인을 빨리 고치기 위해 오류 정보를 개발자에게 보낼 수 있습니다.

- **동의한 경우에만**: 처음 오류가 났을 때 패널 안에서 한 번 묻습니다. [보내기]를 누르거나 설정(⚙)에서 직접 켜기 전에는 아무것도 보내지 않습니다.
- **보내는 때**: 동의한 상태에서 질문을 찾지 못하는 오류가 확인되었을 때만 보냅니다. 같은 브라우저에서 같은 사이트·오류 종류·버전은 하루 한 번만 보냅니다.
- **보내는 항목**
  - 사이트 이름(ChatGPT/Claude/Gemini), 오류 종류, 확장 버전, 선택자 버전
  - 질문·답변 요소 개수 (0 / 1 / 2개 이상 세 구간으로만)
  - 질문 위치를 찾는 데 쓰는 페이지 구조 이름: 태그 이름, 속성 이름, 클래스 이름, 그리고 `role`, `data-testid` 같은 몇몇 구조 속성의 값 (예: `user-message`). 영문 소문자와 `-`, `_`로만 된 이름만 보내고, 숫자나 공백이 섞인 값은 보내지 않습니다.
- **보내지 않는 항목**: 질문·답변 내용, 대화 제목, 대화 주소, 계정 정보, 쿠키 등 위 항목 외의 모든 정보.
- **전달 경로**: 확장 → Cloudflare Workers(개발자가 운영하는 수신 서버) → Resend(메일 발송 서비스) → 개발자 메일.
  - 수신 서버는 같은 보고가 반복되지 않게 "사이트:오류 종류:버전:날짜" 표시와 하루 발송 수만 저장하며, 2일 뒤 자동 삭제됩니다.
  - 보낸 사람의 IP 주소는 짧은 시간에 너무 많이 보내는 것을 막는 데만 잠깐 쓰고 저장하지 않습니다.
  - 받은 오류 정보는 사이트 변경 원인을 확인하고 고치는 데만 사용하며, 확인 후 즉시 삭제합니다. 따로 보관하지 않습니다.
- **끄는 방법**: 패널의 설정(⚙)에서 "오류 정보 개발자에게 보내기" 체크를 해제하면 그 즉시 보내지 않습니다.

## 브라우저에 저장하는 정보
지원 사이트의 브라우저 저장소(localStorage)에 아래 설정만 저장합니다. 외부로 전송하지 않습니다.
- 고른 테마 색상
- 즐겨찾기 기능 켜짐/꺼짐
- 별표한 질문: 대화 주소 경로와 질문 식별자(사이트의 질문 ID 또는 짧은 해시)만 저장하며, 질문 내용은 저장하지 않습니다.

저장된 값은 해당 사이트의 브라우저 데이터를 삭제하면 함께 삭제됩니다.

확장 자체 저장소(IndexedDB)에는 아래 두 가지만 저장합니다. 사이트 페이지에서는 읽을 수 없고, 확장을 삭제하면 함께 삭제됩니다.
- 오류 정보 보내기 동의 여부 (보내기 / 안 함)
- 이미 보낸 오류 표시 (사이트:오류 종류:버전:날짜, 하루 한 번만 보내기 위해)

## 권한 사용
- activeTab: 현재 탭에서만 동작하기 위한 최소 권한
- 오류 정보 보내기는 추가 권한 없이 동작합니다.

연락처: pikiforyou@gmail.com

최종 수정: 2026.12.02

---

# Aicus Privacy Policy

## Overview
Aicus is committed to protecting user privacy. All features run inside your browser, and Aicus does not collect personal data. When an error needs to be reported, the error information described below is sent only if you have agreed to it.

## Data Collection
- **NO personal data collection**: Aicus does not collect any personal information
- **NO tracking**: No user behavior tracking or analytics
- **NO conversation data sent**: Your questions and chats are never sent anywhere
- **Error report**: Sent only with your consent (see below)

## Permission Usage
- **activeTab**: Used only to read conversation elements on supported AI chat websites
- **Site access**: The extension runs only on ChatGPT, Claude AI, and Google Gemini pages. No extra host permissions are requested.

## Data Processing
- Reads DOM elements to identify user questions
- Creates local navigation lists
- Your questions and conversations never leave your device

## Error Report (only with your consent)
When a site changes its layout and Aicus can no longer find your questions, you can let Aicus send an error report to the developer so it can be fixed faster.

- **Only with your consent**: Aicus asks once, inside the panel, the first time the error happens. Nothing is sent until you click "Send" (보내기) or turn it on yourself in settings (⚙).
- **When it is sent**: Only after the error is confirmed while consent is on. At most once a day per site, error type, and version from the same browser.
- **What is sent**
  - Site name (ChatGPT/Claude/Gemini), error type, extension version, selector version
  - Counts of question/answer elements, as ranges only (0 / 1 / 2 or more)
  - Page structure names used to locate questions: tag names, attribute names, class names, and the values of a few structural attributes such as `role` and `data-testid` (e.g. `user-message`). Only names made of lowercase letters, `-` and `_` are sent; values containing digits or spaces are dropped.
- **What is never sent**: question or answer text, conversation titles or URLs, account details, cookies, or anything else not listed above.
- **Where it goes**: extension → Cloudflare Workers (receiving server run by the developer) → Resend (email delivery service) → the developer's email.
  - To avoid duplicates, the server stores only a "site:error type:version:date" marker and a daily send count, both deleted automatically after 2 days.
  - Your IP address is used only briefly to block too many requests in a short time, and is not stored.
  - Reports are used only to find and fix site layout changes, and are deleted right after review. They are not kept.
- **How to turn it off**: Uncheck "오류 정보 개발자에게 보내기" (send error info to the developer) in the panel settings (⚙). Sending stops immediately.

## Data Stored in Your Browser
Only these settings are saved in the supported site's browser storage (localStorage). They are never sent anywhere.
- Your chosen theme color
- Whether the favorites (star) feature is on
- Starred questions: the conversation path and a question identifier (the site's question ID or a short hash) only — question text is never stored

These values are deleted when you clear that site's browsing data.

The extension's own storage (IndexedDB) keeps only two things. Websites cannot read it, and it is deleted when you remove the extension.
- Whether you allowed error reports (send / don't send)
- Markers for errors already reported (site:error type:version:date, to send at most once a day)

## Contact
For questions about this privacy policy: pikiforyou@gmail.com

Last updated: 2026.12.02

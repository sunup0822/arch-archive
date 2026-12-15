# 한국 현대 건축 아카이브

카카오맵 위에 답사한 건축물을 핀으로 모으고, 목록·상세 화면으로 다시 보는 정적 웹사이트입니다.

- **지도**: 카카오맵(일반/스카이뷰 전환, 확대·축소). 핀 색: 벽돌색 = 한국작가, 파란색 = 외국작가
- **입력**: 건축명으로 장소 검색 → 결과를 고르면 주소·좌표·지역이 자동으로 채워짐. 주소 검색, 지도 클릭으로 핀 옮기기도 가능
- **저장**: Supabase(무료) DB + 사진 저장소. 누구나 볼 수 있고, 로그인한 관리자만 쓰기
- **설정 전**: `config.js`가 비어 있으면 *체험 모드* — 이 브라우저(localStorage)에만 저장됩니다

## 파일

| 파일 | 내용 |
|---|---|
| `index.html` | 화면 구조 |
| `style.css` | 디자인 |
| `app.js` | 동작 (지도, 검색, 저장, 로그인) |
| `config.js` | **키 3개만 채우면 됨** |
| `schema.sql` | Supabase에서 한 번 실행할 SQL |

---

## 설치 순서 (약 20분)

### 1. Supabase — DB와 사진 저장소

1. https://supabase.com 가입 → **New project** (지역은 Northeast Asia (Seoul) 추천)
2. 왼쪽 **SQL Editor** → `schema.sql` 내용을 붙여 넣고 **Run**
3. **Authentication → Users → Add user → Create new user**
   - 내 이메일·비밀번호 입력, *Auto Confirm User* 체크 → 이 계정이 관리자 계정
4. **Authentication → Sign In / Providers**(또는 Settings)에서 **Allow new users to sign up** 끄기
   (다른 사람이 가입해서 기록을 고치는 것을 막습니다)
5. **Project Settings → API**(또는 Data API)에서 두 값을 복사
   - Project URL → `SUPABASE_URL`
   - `anon` `public` 키 → `SUPABASE_ANON_KEY`
   (anon 키는 공개되어도 되는 키입니다. 쓰기 권한은 위 SQL의 규칙이 막아 줍니다. `service_role` 키는 절대 넣지 마세요.)

### 2. 사이트 올리기 — GitHub Pages

1. GitHub에서 새 저장소 만들기 (예: `arch-archive`, Public)
2. **Add file → Upload files**로 이 폴더의 파일 전부 업로드 → Commit
3. **Settings → Pages → Build and deployment → Source: Deploy from a branch**, Branch: `main` / `(root)` → Save
4. 1~2분 뒤 주소가 생깁니다: `https://<내아이디>.github.io/arch-archive/`

### 3. 카카오 — 지도 키

1. https://developers.kakao.com 로그인 → **내 애플리케이션 → 애플리케이션 추가하기**
2. **앱 키**에서 **JavaScript 키** 복사 → `KAKAO_JS_KEY`
3. **플랫폼 → Web → 사이트 도메인 등록**에 아래 두 개 추가
   - `https://<내아이디>.github.io`
   - `http://localhost:8000` (내 컴퓨터에서 미리 볼 때)
4. **카카오맵 사용 설정**: 앱 설정 메뉴에 *카카오맵* 항목이 보이면 **사용 설정 ON** (최근 앱은 이 단계가 필요합니다)

### 4. config.js 채우기

```js
window.CONFIG = {
  KAKAO_JS_KEY: "카카오 JavaScript 키",
  SUPABASE_URL: "https://xxxx.supabase.co",
  SUPABASE_ANON_KEY: "anon 키",
  ...
};
```

GitHub에서 `config.js`를 열고 연필(Edit) 버튼으로 고친 뒤 Commit 하면 1~2분 뒤 반영됩니다.

### 5. 사용

- 사이트 오른쪽 위 **관리자 로그인** → 1-3에서 만든 이메일/비밀번호
- **+ 답사 기록하기** → 건축명 입력 → **장소 찾기** → 결과 선택 → 사진·건축 정보·감흥 입력 → 저장
- 방문자는 로그인 없이 지도·목록·상세를 볼 수 있습니다

---

## 내 컴퓨터에서 미리 보기

`index.html`을 더블클릭하면 카카오 지도가 뜨지 않습니다(등록된 도메인이 아니라서). 폴더에서:

```bash
python3 -m http.server 8000
```

그다음 브라우저에서 http://localhost:8000 을 엽니다.

## 문제 해결

| 증상 | 확인할 것 |
|---|---|
| 지도 자리에 “지도를 표시할 수 없습니다” | 카카오 키, 플랫폼 Web 도메인 등록(주소 끝 `/` 없이), 카카오맵 사용 설정 |
| “기록을 불러오지 못했습니다” | `schema.sql`을 실행했는지, URL·anon 키가 맞는지 |
| 저장 시 “row-level security” 오류 | 관리자 로그인이 되어 있는지 |
| 사진 업로드 실패 | `schema.sql`의 3) 사진 저장소 부분이 실행됐는지 |

## 무료 한도 (참고)

- Supabase 무료: DB 500MB, 사진 저장소 1GB. 사진은 올릴 때 긴 변 2000px로 줄여 한 장 약 0.3~0.8MB → 1,000장 이상 가능
- Supabase 무료 프로젝트는 일주일 동안 접속이 없으면 일시 정지될 수 있습니다. 대시보드에서 **Restore**를 누르면 돌아옵니다
- 카카오맵 JavaScript API는 일일 호출 한도가 넉넉해 개인 아카이브에는 충분합니다

# 라면가게 POS — Antigravity 작업 지침 (`GEMINI.md`)

> 이 파일은 Antigravity가 매 채팅에서 자동으로 읽는 프로젝트 지침입니다.
> 기존 [AGENTS.md](./AGENTS.md), [HANDOFF.md](./HANDOFF.md), [README.md](./README.md)의 핵심 규칙과 이 작업 환경에서 확인된 운영·개발 주의사항을 정리했습니다.
> **Next.js 16 주의**: 이 프로젝트는 Next.js 16.5.x를 사용합니다. Next.js API·라우트·설정을 수정하기 전에는 반드시 설치된 `node_modules/next/dist/docs/`에서 해당 버전의 가이드를 확인하고, `AGENTS.md` 상단의 `<!-- BEGIN:nextjs-agent-rules -->` 및 `<!-- BEGIN:nextjs-agent-upgrade -->` 블록을 임의로 삭제하지 마세요.

---

## 1. 프로젝트 개요 및 기술 스택

동아리 라면가게의 현장 주문, 결제 확인, 주방 조리, 테이블 점유 및 퇴실을 관리하는 POS 웹 앱입니다. 카운터(`/`)와 주방(`/kitchen`)이 동일한 Supabase Cloud PostgreSQL DB를 실시간으로 공유합니다.

- **저장소**: `thdtmddn/dongari-noodle` (`main` 브랜치)
- **런타임/프레임워크**: Node.js 26, npm, Next.js 16.5.3 (App Router, Turbopack), React 19.3.1, TypeScript(strict)
- **UI/스타일**: Tailwind CSS v4 (`@tailwindcss/turbopack`), shadcn/ui (`base-nova`, `@base-ui/react`), ReUI, Pretendard, Lucide React, Sonner
- **데이터/검증/테스트**: `@supabase/supabase-js` v2, Zod v4, `server-only`, Vitest (`tests/pos.test.ts`), Playwright (`tests/pos.spec.ts`)
- **현재 기능 범위**: 직원이 매장에서 결제를 확인하면 POS에 **결제 사실과 시각만 기록**합니다. 가격 계산, 결제 금액 저장, PG·카드 연동, 로그인 인증 기능은 구현되어 있지 않습니다(신뢰된 내부망 운영 전제).

---

## 2. 디렉터리 구조 및 코드 책임

| 경로 | 역할 |
| --- | --- |
| `src/app/` | 페이지(`/`, `/kitchen`), 공통 레이아웃(`layout.tsx`), API Route Handler, CSS(`globals.css`, `pos.css`) |
| `src/features/pos.tsx` | 카운터·주방 공통 `"use client"` 진입점, 상단 네비게이션, 연결 상태 표시, 실시간 시계 |
| `src/features/counter/` | `counter.tsx`(인원·주문상세·결제완료·퇴실·결제내역 팝업, 키보드 단축키), `floor.tsx`(통계 4종 카드, 테이블 배치도, 현황 목록) |
| `src/features/orders/` | `guest-count.tsx`(ReUI `NumberField` 인원 입력), `order-form.tsx`(고객별 라면·토핑 주문 생성/수정 폼) |
| `src/features/kitchen/` | `kitchen.tsx`(결제 완료 주문의 조리 대기열, 조리 시작·완료 처리) |
| `src/components/order-info.tsx` | 공통 `StatusBadge`, `Elapsed`(점유 경과 시간), `Summary`(고객별 메뉴 요약) |
| `src/components/ui/`, `src/components/reui/` | shadcn/ui 및 ReUI 공용 컴포넌트 (`LoadingButton`, `Dialog`, `AlertDialog`, `Badge`, `NumberField` 등) |
| `src/hooks/use-pos.ts` | 상태 조회(`/api/state`), Supabase Realtime(`pos_signal`) 구독, 보완 폴링, 변경 요청 직렬화/잠금(`mutate`, `refresh`) |
| `src/lib/pos.ts` | 테이블 수·최대 인원·메뉴 상수, 주문/스냅샷 타입, 시간·기간·메뉴명 포맷 함수 |
| `src/lib/validation.ts` | Zod 주문 생성/수정 스키마(`createSchema`, `editSchema`) 및 허용 상태 전이(`transitions`) |
| `src/lib/supabase/server.ts` | `server-only` DB 접근, `respond()` 공통 응답/오류 처리, `snapshot()`, `saveOrder()`, `transition()` |
| `supabase/migrations/` | DB 스키마, 제약, 부분 유일 인덱스, RLS, 상태 전이/신호 트리거, `pos_state()` 통계 RPC |
| `tests/` | Vitest 단위 테스트(`pos.test.ts`), Playwright E2E(`pos.spec.ts`) |

### 아키텍처 원칙

- 페이지와 Route Handler는 얇게 유지합니다. 화면 로직은 `src/features/`, 공통 도메인 규칙은 `src/lib/`, DB 접근은 `src/lib/supabase/server.ts`에 둡니다.
- `Pos`(`src/features/pos.tsx`)의 `"use client"` 경계와 `src/lib/supabase/server.ts`의 `server-only` 경계를 유지합니다.
- 기존 구조·컴포넌트를 우선 재사용하고, 요청 범위를 넘어선 불필요한 의존성 추가나 리팩터링을 피합니다.
- 경로 별칭은 `@/`를 사용하고, 타입 전용 import는 `import type` 또는 `type` 지정자를 사용합니다.

---

## 3. 도메인 및 주문 업무 규칙

- **테이블·인원 제한**: 테이블 `1~8`번(`tableCount = 8`), 주문당 인원 `1~12`명(`maxGuests = 12`).
- **메뉴 (`src/lib/pos.ts`)**: 고객마다 라면 1개(필수)와 토핑 1개(기본 `none`)가 필요하며 `guestCount === selections.length`여야 합니다.
  - 라면: `yeol`(열라면), `sesame`(참깨라면)
  - 토핑: `none`(추가 안 함, 폼 버튼 표시: `없음`), `green-onion`(파), `cheese`(치즈), `rice-cake`(떡)
- **주문 상태 전이 (DB 저장 상태)**:
  `pending`(결제 대기) → `awaiting_cook`(조리 대기) → `cooking`(조리 중) → `dining`(식사 중) → `departed`(퇴실)
  - `empty`(빈 테이블)와 `paid`(결제 내역)는 **표시용 상태**입니다. DB 활성 상태와 구분합니다.
- **세션 및 제약**:
  - 주문과 점유 세션은 **동일한 ID**를 사용합니다(결제 이후 활성 주문에 `sessionId` 포함).
  - 테이블당 활성 주문(`status <> 'departed'`)은 **1건**만 허용됩니다(`pos_one_active_table` 부분 유일 인덱스). 퇴실 처리 후 새 주문을 받을 수 있습니다.
  - 인원·메뉴 수정은 `pending` 상태에서만 허용됩니다.
  - 주방(`/kitchen`)은 결제 완료 시 `public.pos_order_items`로 분리된 **개별 메뉴 항목**(`awaiting_cook`, `cooking`)만 **결제 시각(`paidAt`)·주문 ID·항목 순번(`itemIndex`) 오름차순**으로 표시합니다.
  - 첫 메뉴 조리 시작 시 테이블이 `cooking`이 되고, **모든 메뉴가 조리 완료되면** 테이블이 `dining`(식사 중)으로 전환됩니다. 카운터와 주방에 `조리 완료 / 주문 메뉴 갯수`를 표시합니다.
  - 식사/점유 경과 시간(`Elapsed`)은 **모든 메뉴 조리 완료 시각(`diningStartedAt`)**부터 계산합니다.
- **시각 기록 및 통계**:
  - `created_at` 외의 `updated_at`, `paid_at`, `cooking_started_at`, `dining_started_at`, `departed_at` 및 `pos_order_items`의 조리 시각은 DB 트리거가 기록합니다.
  - 통계(`waitToComplete`, `cookingToComplete`는 메뉴 항목별, `waitToDeparture`는 주문별)와 최근 결제 내역(최대 30건)은 서버 RPC `public.pos_state()`가 전체 결제 기록 기준으로 계산합니다. 각 평균은 해당 종료 시각이 기록된 항목/주문만 집계합니다.
- **연쇄 영향 확인**: 메뉴 ID, 상태, 테이블 수, 인원 제한을 바꿀 때는 `src/lib/pos.ts`, `src/lib/validation.ts`(Zod), SQL 제약·트리거, 배치도/단축키, 기존 결제 내역 호환성, 테스트(`tests/pos.test.ts`, `tests/pos.spec.ts`)를 모두 점검합니다.

---

## 4. API, 동기화 및 데이터 무결성

### HTTP API (`Cache-Control: no-store`)

| 메서드 | 경로 | 역할 |
| --- | --- | --- |
| `GET` | `/api/health` | DB 연결 확인 (`{"ok":true}`) |
| `GET` | `/api/state` | 활성 주문, 최근 결제 30건, 통계, 메뉴·제한 스냅샷 |
| `POST` | `/api/orders` | 새 주문 생성 (`201`) |
| `PATCH` | `/api/orders/[id]` | `pending` 주문 인원·메뉴 수정 (`If-Match: updatedAt`) |
| `POST` | `/api/orders/[id]/pay` | 결제 완료 (`pending` → `awaiting_cook`, `If-Match: updatedAt`) |
| `POST` | `/api/items/[id]/[action]` | 메뉴별 `start`(조리 시작), `complete`(조리 완료, `If-Match: updatedAt`) |
| `POST` | `/api/sessions/[id]/[action]` | `depart`(퇴실) |

### 동기화 및 동시성 규칙

- **DB가 단일 진실 공급원**: Realtime(`public.pos_signal`)은 갱신 신호(`revision` UPDATE)만 보내고, 클라이언트는 `usePos()`를 통해 `/api/state`를 다시 조회합니다.
- **폴링 및 복구**: Realtime 연결 중 15초, 연결 끊김/오프라인 시 3초 간격 보완 폴링을 유지하며 `online`, `pageshow`, `visibilitychange`, Realtime 재연결 시 즉시 `refresh()`합니다.
- **순서·잠금·초안 보존**: 조회 요청은 큐로 직렬화하여 오래된 응답이 최신 상태를 덮지 않게 하고, 변경 요청(`mutate`)은 잠금(`lock`, `busy`)으로 중복 실행을 막은 뒤 완료 시 재조회합니다. `OrderForm`의 작성 중 초안은 백그라운드 스냅샷 갱신과 독립적으로 유지합니다.
- **충돌 방지 및 오류 처리**: 수정·결제의 `If-Match`(`updatedAt`), 상태 변경의 이전 상태 조건, DB 유일 인덱스/트리거를 유지합니다. 모든 외부 입력은 Zod와 양의 정수 ID 검증을 거치며 `respond()`를 통해 한국어 오류 메시지와 상태 코드(`400`, `404`, `409`, `413`, `503`)를 일관되게 반환합니다.

---

## 5. 배포 연동(GitHub · Vercel · Supabase) 및 보안

### 인프라 연결 구조

- **GitHub**: `thdtmddn/dongari-noodle` (Public, 기본 브랜치 `main`). `main` 푸시 시 Vercel 프로덕션으로 자동 배포됩니다.
- **Vercel**: 팀 `thdtmddn` / 프로젝트 `dongari-noodle` (`https://dongari-noodle.vercel.app`, Next.js, Node.js `26.x`).
  - **Supabase Marketplace Integration**이 `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_*`, `POSTGRES_*` 등 18개 변수를 자동 주입하며, `POS_SERVER_TOKEN`은 수동(`sensitive`)으로 등록되어 있습니다.
  - **환경 변수 타깃 주의**: 현재 모든 환경 변수가 **`production` 타깃에만** 설정되어 있습니다. Preview 배포에서 DB 연결이 필요하면 `preview` 타깃 설정 또는 별도 테스트 DB 연결이 필요합니다.
  - **Deployment Protection(SSO)**: `ssoProtection`이 `all_except_custom_domains`로 활성화되어 있어 `*.vercel.app` 접속 시 Vercel 로그인을 요구할 수 있습니다. 매장 기기에서 로그인 없이 접속하려면 커스텀 도메인 연결 또는 보호 설정 변경을 검토하세요.
- **Supabase Cloud**: 프로젝트 `dongari-noodle` (`ref: nyothtisfmvmnxuxdvww`, 리전 `ap-south-1`, PostgreSQL 17).
  - 로컬 `.env.local`과 Vercel 프로덕션이 **동일한 Supabase 프로젝트**를 바라봅니다.
  - 테이블 구성: `public.pos_orders`(RLS ON), `public.pos_signal`(RLS ON), `pos_private.server_keys`(RLS OFF — `pos_private` 스키마 비노출 + `pos_private.is_server()`가 `security invoker`로 조회). **주의**: 정책 없이 `pos_private.server_keys`에 RLS만 켜면 `is_server()` 조회가 막혀 전체 API가 차단되므로, RLS 적용 시 `is_server()`의 `security definer` 전환 또는 정책 설계를 함께 진행해야 합니다.

### 환경 변수, 마이그레이션 및 운영 DB 보호

- **환경 변수 (`.env.local`, Git 제외)**:
  - `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`: 공개 가능, 브라우저 Realtime 구독 및 서버 클라이언트 초기화에 사용.
  - `POS_SERVER_TOKEN`: **서버 전용 비밀 토큰**(`x-pos-token` 헤더). SHA-256 해시가 `pos_private.server_keys`에 저장되어 RLS와 `pos_state()`에서 검증됩니다. 클라이언트 코드, `NEXT_PUBLIC_` 변수, 로그, 문서, Git에 절대 노출하지 마세요.
- **마이그레이션**: 스키마 변경 시 기존 마이그레이션(`supabase/migrations/20261219141002_noodle_pos.sql`) 이후의 새 타임스탬프 SQL 파일로 추가하고, 기존 주문·결제 내역과의 호환성 및 RLS·권한·트리거·RPC 영향을 검토합니다.
- **운영 DB 쓰기 금지 원칙**: `.env.local`이 Vercel 프로덕션과 같은 실제 Supabase Cloud DB에 연결되어 있습니다. 명시적인 요청 없이 테스트 주문 생성·결제·조리·퇴실, 초기화, 마이그레이션 적용, E2E 실행을 수행하지 마세요. 브라우저로 화면을 탐색할 때도 초안 입력까지만 확인하고 전송/상태 변경 버튼(`보내기`, `결제 완료`, `조리 시작`, `조리 완료`, `퇴실 처리`)은 누르지 않습니다.

---

## 6. UI, 디자인 및 접근성

- 한국어 운영 UI, Pretendard 글꼴, 주황색 주요 액션(`#ec5025` / `--primary`), 상태별 색상+점(`status-dot`)+텍스트 배지를 유지합니다. 공통 토큰은 `src/app/globals.css`, POS 화면 레이아웃·반응형·팝업 스타일은 `src/app/pos.css`에 둡니다.
- 요청 처리 중에는 `LoadingButton`과 `busy` 상태로 중복 클릭을 차단하고, 연결 장애(`offline`) 시 상태 변경 액션을 제한합니다. 오류는 Sonner 토스트로 안내합니다.
- **키보드 단축키 및 포커스**: 카운터 숫자키 `1`~`8`(테이블 선택), 인원 팝업 `↑`/`↓`, 주문 폼 `Ctrl+Enter`(전송), `Esc`(창 닫기/배치도 복귀), 닫힘 시 직전 테이블(`#table-{n}`) 포커스 복귀를 유지합니다. 입력 필드와 모달 상태를 고려해 단축키가 충돌하지 않게 합니다.
- **태블릿/모바일 터치**: 터치하기 쉬운 버튼 크기, 작은 화면에서의 가로 넘침 및 다이얼로그 잘림 방지, 접근 가능한 이름(`aria-label`), 다이얼로그 제목·설명을 유지합니다.

---

## 7. Antigravity 개발·검증 환경 메모 (Windows)

- **PowerShell 실행 정책 주의**: 이 PC의 Windows PowerShell에서는 `npm.ps1` 실행이 차단되어 있습니다. 터미널에서 `npm` 대신 **`npm.cmd`**를 사용하세요.
  ```powershell
  npm.cmd run dev
  npm.cmd run lint
  npm.cmd run typecheck
  npm.cmd test
  npm.cmd run build
  ```
- **개발 서버 및 브라우저 탐색**: Windows에서 샌드박스 내부에 띄운 로컬 서버는 브라우저나 후속 명령에서 접근할 수 없으며 Supabase Cloud 네트워크에도 연결되지 않습니다. 개발 서버(`npm.cmd run dev`)를 열어 브라우저로 확인할 때는 샌드박스 외부에서 백그라운드 데몬으로 실행해야 합니다.
- **빌드 시 `.next` `EPERM` 주의**: 프로젝트가 OneDrive 폴더(`c:\Users\songs\OneDrive\AI-Workspace\dongari-noodle`)에 위치해 있어 `npm.cmd run build` 시 기존 `.next/static/` 삭제 단계에서 `EPERM`이 발생할 수 있습니다(`HANDOFF.md` 참고). 발생 시 실행 중인 `next dev` 프로세스나 OneDrive 동기화 점유 여부를 먼저 확인하세요.
- **검증 기준**:
  - 코드 변경 시 영향 범위에 따라 `lint`, `typecheck`(`next typegen && tsc --noEmit`), `test`(Vitest), `build`를 실행하고, 실행하지 못한 검증은 완료 보고에 사유와 함께 명시합니다.
  - Playwright E2E(`npm.cmd run test:e2e`)는 Chrome을 사용하며 실제 주문 쓰기와 결제 기록 1건을 남깁니다. 반드시 **활성 주문이 없는 별도 테스트 DB**에 연결된 서버 주소를 `$env:POS_E2E_URL`로 지정해 실행하세요.
  - 설치·환경 설정·운영 방법이 바뀌면 `README.md`, `.env.example`, `AGENTS.md`, `GEMINI.md`의 일치 여부를 함께 확인합니다.
- **Git 커밋 규칙**:
  - 사용자의 메시지 하나에 대한 요청 작업을 모두 끝낼 때마다 변경 사항을 `git commit` 합니다.
  - 커밋 메시지는 실제 작업 및 변경 내용에 맞게 **영어**로 작성합니다.

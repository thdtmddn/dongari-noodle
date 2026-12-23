# 라면가게 POS 프로젝트 인수인계

## 1. 프로젝트 개요

동아리에서 운영하는 라면가게의 현장 주문과 테이블 관리를 위한 POS 웹 애플리케이션이다. 카운터 직원이 주문을 입력하고 결제를 확인하면 주방 직원이 실시간으로 조리할 주문을 받아 처리한다. 조리 완료 후 카운터에서 식사 시간과 퇴실을 관리한다.

| 항목 | 내용 |
| --- | --- |
| 저장소 | [thdtmddn/dongari-noodle](https://github.com/thdtmddn/dongari-noodle) |
| 기준 브랜치 및 커밋 | `main`, `a4713d1` (인수인계 문서 작성 전) |
| 카운터 | `/` — 주문 입력, 결제 확인, 테이블 관리, 결제 내역, 운영 통계 |
| 주방 | `/kitchen` — 결제된 주문 확인, 조리 시작과 완료 |
| 실행 환경 | 카운터 PC와 주방 PC 또는 태블릿의 웹 브라우저 |
| 데이터 저장 | Supabase Cloud의 PostgreSQL |
| 개발 환경 | Node.js 26, npm, Next.js 16.5.3, React 19.3.1, TypeScript(strict) |
| UI | Tailwind CSS 4, shadcn/ui(Base UI, `base-nova`), ReUI, Pretendard |
| 기타 | Supabase JS 2.120.1, Zod 4.6.7, Sonner, Lucide React |

현재 구조는 레거시 POS를 Next.js와 Supabase로 전환한 뒤, 기존 카운터·주방 화면 스타일을 복원하고 팝업과 주문·결제 로딩 동작을 개선한 상태다. 실제 결제는 매장 직원이 확인하고 POS에는 결제 사실과 시각을 기록한다. 가격 계산, 결제 금액 저장, PG·카드 결제 연동 기능은 현재 구현되어 있지 않다.

작업하기 전에 반드시 [AGENTS.md](AGENTS.md)를 읽는다. 이 파일에 프로젝트별 업무 규칙과 개발 지침이 있으며, Next.js 코드를 변경할 경우 설치된 버전의 `node_modules/next/dist/docs/`에서 관련 가이드를 먼저 확인해야 한다.

## 2. 구동 방법

### 기존 개발 환경에서 시작하기

Node.js 26과 npm이 필요하다. 프로젝트 루트에서 다음 명령을 실행한다.

```powershell
npm ci
npm run dev
```

기본 접속 주소는 다음과 같다. 포트가 사용 중이면 개발 서버가 출력한 실제 주소를 확인한다.

| 주소 | 기능 |
| --- | --- |
| http://localhost:3000/ | 카운터 |
| http://localhost:3000/kitchen | 주방 |
| http://localhost:3000/api/health | DB 연결 상태 (`{"ok":true}` 정상) |
| http://localhost:3000/api/state | 현재 주문, 결제 내역, 통계 JSON |

작성 시점의 PC에는 `node_modules`와 `.env.local`이 있으며 Node.js `v26.14.0`, npm `11.21.3`을 확인했다. 다른 PC에 인계할 경우 아래 환경 변수를 설정해야 한다. `.env.local`은 Git에 포함되지 않는다.

### 운영 또는 다른 기기에서 실행하기

운영용 빌드와 실행 명령은 다음과 같다.

```powershell
npm ci
npm run build
npm start
```

카운터 PC가 서버인 경우, 주방 태블릿을 같은 네트워크에 연결하고 서버 PC의 내부 IP와 포트로 접속한다. Windows에서는 `ipconfig`로 서버 PC의 IPv4 주소를 확인할 수 있다. 예를 들어 서버 IP가 `192.168.0.10`이면 주방은 `http://192.168.0.10:3000/kitchen`을 사용한다. 필요하면 Next.js 실행 시 `--hostname 0.0.0.0`을 지정하고 방화벽 설정을 확인한다.

현재 앱과 HTTP API는 로그인 없이 동작하므로 운영 기기만 접근할 수 있는 신뢰된 네트워크에서 서비스를 제공한다. 외부에서 접속할 수 있도록 공개하는 것은 별도의 인증 및 접근 제어 설계가 필요한 운영 환경 변경이다.

## 3. 환경 변수와 Supabase 설정

`.env.local`에 다음 세 변수가 필요하다. 예시는 [.env.example](.env.example)을 참고한다.

```dotenv
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=
POS_SERVER_TOKEN=
```

| 변수 | 용도 |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase 프로젝트 URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | 브라우저의 Realtime 구독 및 서버의 Supabase 클라이언트 연결 |
| `POS_SERVER_TOKEN` | 주문 데이터에 접근할 권한을 확인하기 위한 서버 전용 비밀 토큰 |

기존 DB를 그대로 사용하는 경우 현재 운영 환경의 세 값을 안전한 방식으로 전달받아 설정한다. `NEXT_PUBLIC_` 변수는 브라우저 빌드에 포함되므로 변경 시 새로 빌드한다. `POS_SERVER_TOKEN`은 클라이언트, 로그, 문서, Git에 노출하면 안 된다.

### 새 Supabase 프로젝트로 이전하거나 테스트 환경을 만들 때

1. Supabase SQL Editor에서 `supabase/migrations/`의 SQL 파일을 시간순으로 적용한다. 현재 초기 마이그레이션은 [20261219141002_noodle_pos.sql](supabase/migrations/20261219141002_noodle_pos.sql)이다. 기존 운영 DB에는 초기 마이그레이션이 이미 적용되었다고 README에 기록되어 있다.
2. `.env.example`을 `.env.local`로 복사한 후 해당 프로젝트 URL과 Publishable Key를 입력한다. `POS_SERVER_TOKEN`은 빈 상태로 둔다.
3. 프로젝트 루트에서 아래 명령을 한 번 실행한다. 새로운 무작위 토큰이 `.env.local`에 저장되고 DB에 등록할 SHA-256 해시만 화면에 출력된다.

```powershell
node -e "const c=require('node:crypto'),fs=require('node:fs');const t=c.randomBytes(32).toString('hex');const file='.env.local';const env=fs.readFileSync(file,'utf8');if(!/^POS_SERVER_TOKEN=\r?$/m.test(env))throw Error('Check token field');fs.writeFileSync(file,env.replace(/^POS_SERVER_TOKEN=/m,'POS_SERVER_TOKEN='+t));console.log(c.createHash('sha256').update(t).digest('hex'))"
```

4. SQL Editor에서 출력된 64자리 해시를 다음 쿼리에 넣어서 등록한다.

```sql
insert into pos_private.server_keys(digest) values ('여기에_64자리_해시');
```

5. 서버를 재시작한 후 `/api/health`에서 `{"ok":true}`를 확인한다. 기존 DB의 마이그레이션 적용 여부를 먼저 확인하고 신규 마이그레이션은 별도 파일로 관리한다.

## 4. 실제 운영 흐름

### 카운터 (`/`)

1. 테이블 배치도나 현황 목록에서 테이블을 선택한다. 데스크톱에서는 숫자키 `1`~`8`로 선택할 수 있다.
2. 비어 있는 테이블은 인원 입력 팝업을 열며 초기값은 2명이다. 인원은 1~12명이고 `↑`/`↓`로 조절할 수 있다.
3. `다음`을 누른 후 고객별 라면과 토핑을 선택한다. 라면은 필수이고 토핑은 기본적으로 없음이다. `보내기` 또는 `Ctrl+Enter`로 주문을 생성한다.
4. 주문은 `결제 대기`가 된다. 결제 전에는 `주문 변경`으로 인원과 메뉴를 수정할 수 있다.
5. 실제 결제 확인 후 `결제 완료`를 누르면 조리 대기로 넘어간다. 확인 팝업의 `확인` 버튼으로 배치도에 돌아간다.
6. 주방이 조리 완료하면 테이블이 식사 중으로 바뀌고 점유 시간 표시가 증가한다. 식사 종료 시 `퇴실`을 누르고 확인하면 테이블이 비워진다.
7. 상단의 `결제 내역` 버튼으로 최근 30건과 고객별 주문 메뉴를 확인할 수 있다. 상단 통계 카드와 테이블 현황에서는 이용 현황과 평균 시간을 확인할 수 있다.

`Esc`는 팝업 닫기 또는 주문 폼에서 배치도로 돌아가기 동작에 사용한다. 팝업이나 주문 폼을 닫으면 직전에 선택한 테이블로 포커스가 복귀한다.

### 주방 (`/kitchen`)

- 결제가 완료된 조리 대기·조리 중 주문만 표시하며 결제 시각이 빠른 주문부터 정렬한다.
- 각 주문 카드에서 테이블, 인원, 결제 시각, 고객별 라면과 토핑을 확인한다.
- `조리 시작`을 누르면 조리 중으로, `조리 완료`를 누르면 식사 중으로 변경된다.
- 조리가 완료되면 주방 대기열에서 사라지고 카운터 테이블에 식사 경과 시간이 표시된다.
- 카운터와 주방의 상단 헤더에서 연결 상태를 확인할 수 있다. 연결 장애 시 상태 변경 요청을 제한하고 자동 재조회 또는 `다시 시도`로 복구할 수 있다.

## 5. 업무 규칙과 데이터 모델

업무 상수와 프런트엔드 타입은 [src/lib/pos.ts](src/lib/pos.ts)에 있다.

- 테이블 8개 (1~8번), 주문당 인원 1~12명.
- 고객 한 명당 라면 한 종류와 토핑 선택 한 개를 저장한다. 인원과 메뉴 배열 길이는 같아야 한다.
- 테이블 하나에 활성 주문 하나를 허용한다. 현재 주문의 퇴실 처리가 끝난 뒤 다음 주문을 생성할 수 있다.

| 구분 | 메뉴 | 내부 ID |
| --- | --- | --- |
| 라면 | 열라면 | `yeol` |
| 라면 | 참깨라면 | `sesame` |
| 토핑 | 추가 안 함 | `none` |
| 토핑 | 파 | `green-onion` |
| 토핑 | 치즈 | `cheese` |
| 토핑 | 떡 | `rice-cake` |

### 주문 상태 전이

```mermaid
stateDiagram-v2
    [*] --> pending: 주문 생성
    pending --> awaiting_cook: 결제 완료
    awaiting_cook --> cooking: 조리 시작
    cooking --> dining: 조리 완료
    dining --> departed: 퇴실 처리
```

| DB 상태 | 화면 표시와 동작 | 기록 시각 |
| --- | --- | --- |
| `pending` | 결제 대기, 인원·메뉴 수정 가능 | `created_at` |
| `awaiting_cook` | 조리 대기, 주방에 주문 표시 | `paid_at` |
| `cooking` | 조리 중 | `cooking_started_at` |
| `dining` | 식사 중, 점유 시간 표시 및 퇴실 가능 | `dining_started_at` |
| `departed` | 퇴실, 테이블에 새 주문 가능 | `departed_at` |

`empty`는 활성 주문이 없는 테이블을 화면에 표시하는 상태이며, `paid`는 결제 내역에 사용하는 표시용 상태다. DB에는 위 다섯 상태만 저장한다. 주문과 점유 세션은 동일한 ID를 사용하고 API는 결제 후 활성 주문에 `sessionId`를 제공한다.

### 통계 기준

카운터의 테이블 점유 시간은 조리 완료(`dining_started_at`)부터 계산한다. 평균 시간 통계는 SQL RPC `pos_state()`에서 전체 결제 기록을 기준으로 계산하며, 각 통계는 구간 종료 시각이 기록된 주문만 포함한다.

| 통계 키 | 계산 구간 |
| --- | --- |
| `waitToComplete` | 결제 → 조리 완료 |
| `cookingToComplete` | 조리 시작 → 조리 완료 |
| `waitToDeparture` | 결제 → 퇴실 |

각 통계는 초 단위의 평균 `averageSeconds`와 집계 건수 `count`를 반환하고, 해당 기록이 없으면 평균은 `null`이다. 결제 내역은 최근 30건으로 제한되며 통계는 전체 기록을 집계한다.

## 6. 시스템 구조

```mermaid
flowchart TD
    C[카운터 브라우저] -->|HTTP 조회 및 변경| API[Next.js Route Handlers]
    K[주방 브라우저] -->|HTTP 조회 및 변경| API
    API --> S[서버 DB 모듈]
    S -->|x-pos-token| DB[(Supabase PostgreSQL)]
    DB -->|주문 변경 트리거| R[Realtime pos_signal]
    R -->|갱신 신호| C
    R -->|갱신 신호| K
```

브라우저에서는 `usePos()`를 거쳐 HTTP API로 주문을 조회·변경한다. Supabase Realtime은 주문 데이터를 직접 전달하는 대신 `pos_signal`의 변경을 알리고, 브라우저가 `/api/state`를 다시 조회한다. 두 기기가 같은 DB의 상태를 공유한다.

### 파일별 역할

| 경로 | 담당 기능 |
| --- | --- |
| `src/app/page.tsx`, `src/app/kitchen/page.tsx` | 카운터 및 주방 페이지 진입점 |
| `src/app/layout.tsx` | 공통 레이아웃, 메타데이터, CSS와 Toaster |
| `src/app/api/` | 주문, 결제, 세션 상태 변경, 스냅샷 및 health API |
| `src/features/pos.tsx` | 공통 클라이언트 진입점, 상단 메뉴, 연결 상태 표시 |
| `src/features/counter/counter.tsx` | 주문 상세·인원·결제·퇴실 팝업, 결제 내역, 화면 흐름 |
| `src/features/counter/floor.tsx` | 테이블 배치도, 테이블 현황 목록, 통계 카드 |
| `src/features/orders/guest-count.tsx` | 인원 입력 컴포넌트 |
| `src/features/orders/order-form.tsx` | 고객별 메뉴 입력, 주문 생성 및 수정 폼 |
| `src/features/kitchen/kitchen.tsx` | 조리 대기열 및 조리 상태 변경 |
| `src/components/order-info.tsx` | 주문 요약, 상태 배지, 경과 시간 |
| `src/components/ui/`, `src/components/reui/` | 버튼, 다이얼로그, 카드, 로딩, 배지, 숫자 입력 등의 공통 UI |
| `src/hooks/use-pos.ts` | API 요청, 상태 조회, Realtime 구독, 폴링, 변경 요청 잠금 |
| `src/lib/pos.ts` | 메뉴 및 업무 제한, 주문과 통계 타입, 표시 함수 |
| `src/lib/validation.ts` | Zod 주문 검증 및 상태 전이 정의 |
| `src/lib/supabase/server.ts` | 서버 DB 접근, 응답 직렬화, 입력 검증 및 오류 처리 |
| `src/app/globals.css`, `src/app/pos.css` | 공통 디자인 토큰, 화면별 배치·상태 및 팝업 스타일 |
| `supabase/migrations/` | DB 스키마, 인덱스, RLS, 트리거, 통계 RPC |
| `tests/pos.test.ts`, `tests/pos.spec.ts` | Vitest 단위 테스트, Playwright E2E |

### DB 구성과 동시 작업 처리

- `public.pos_orders`에 주문 ID, 테이블 번호, 인원, 고객별 주문 JSON 배열, 상태와 업무 단계별 시각을 저장한다. 퇴실 주문도 결제 내역과 통계 계산을 위해 보관한다.
- `pos_one_active_table` 부분 유일 인덱스는 `departed` 이외의 동시 활성 주문을 테이블당 1건으로 제한한다.
- `pos_transition` 트리거는 허용된 상태 전이를 검사하고 `updated_at` 및 각 단계의 시각을 기록한다.
- `pos_changed` 트리거는 주문 생성·변경 시 `public.pos_signal`의 `revision`을 갱신한다. Realtime publication은 이 테이블을 구독 대상으로 제공한다.
- `pos_private.server_keys`에는 서버 토큰의 SHA-256 해시를 저장한다. RLS와 `pos_state()`는 `pos_private.is_server()`를 통해 `x-pos-token` 헤더를 검증한다. 브라우저는 공개 키로 갱신 신호를 구독하며 주문 접근용 토큰은 Next.js 서버에서만 사용한다.
- 주문 수정 및 결제 시 UI에서 `updatedAt`을 `If-Match` 헤더로 보낸다. 서버는 이 헤더가 제공되면 해당 버전이 일치하는 주문만 갱신한다. 모든 상태 변경에는 이전 상태 조건을 사용해 여러 기기의 동시 작업이나 오래된 요청으로 인한 충돌을 막는다.

### 클라이언트 동기화

- `usePos()`의 주요 반환값은 `state`, `live`, `offline`, `busy`, `refresh()`, `mutate()`이다.
- Realtime 구독 중에는 15초마다, 구독이 끊기거나 API 조회에 실패하면 3초마다 보완 조회를 수행한다.
- 브라우저의 온라인 복귀, 화면 복귀, Realtime 재연결 때도 상태를 조회한다. 여러 조회를 큐로 직렬화하여 오래된 응답이 최신 응답을 덮어쓰는 문제를 방지한다.
- 주문 변경 요청은 한 번에 하나씩 처리하고 성공·실패 후 최신 상태를 조회한다. 실패는 한국어 Sonner 메시지로 안내한다.
- 주문 폼의 입력 초안은 컴포넌트의 로컬 상태에 저장해 백그라운드 스냅샷 갱신으로 지워지지 않도록 한다. 페이지를 새로고침하거나 폼을 닫는 경우까지 영구 보존하는 저장 기능은 없다.

## 7. HTTP API

| 메서드 | 경로 | 동작 |
| --- | --- | --- |
| `GET` | `/api/health` | DB 연결 확인 |
| `GET` | `/api/state` | 활성 주문, 결제 내역, 통계, 테이블 수·인원 제한·메뉴 반환 |
| `POST` | `/api/orders` | 새 주문 생성 (`201`) |
| `PATCH` | `/api/orders/[id]` | 결제 대기 주문의 인원·메뉴 수정 |
| `POST` | `/api/orders/[id]/pay` | 결제 완료, 조리 대기 상태로 변경 |
| `POST` | `/api/sessions/[id]/start` | 조리 시작 |
| `POST` | `/api/sessions/[id]/complete` | 조리 완료 |
| `POST` | `/api/sessions/[id]/depart` | 퇴실 |

주문 생성 요청의 JSON 예시는 다음과 같다. 실제 주문을 생성하는 요청이므로 예제를 실행할 때는 테스트 환경을 사용한다.

```json
{
  "tableNumber": 1,
  "guestCount": 2,
  "selections": [
    { "ramen": "yeol", "topping": "cheese" },
    { "ramen": "sesame", "topping": "none" }
  ]
}
```

수정은 `guestCount`와 `selections`를 갱신하며 UI는 원래 주문 버전을 `If-Match` 헤더로 전송한다. 결제 API도 동일하게 주문 버전을 보내며 세션 상태 변경은 이전 상태를 확인한다. `state` 응답의 주요 필드는 `active`, `history`, `metrics`이고 활성 주문은 `id`, `tableNumber`, `guestCount`, `selections`, `status`, `createdAt`, `updatedAt`, `paidAt` 등을 갖는다.

서버는 Zod로 주문을 검증하고 양의 안전한 정수인지 확인한 ID를 사용한다. 대표 오류는 `400` 잘못된 입력, `404` 존재하지 않는 주문·경로, `409` 동시 주문·상태 충돌, `413` 64 KiB 초과 요청, `503` 데이터베이스 연결 실패다. API는 `respond()`를 통해 일반적으로 JSON 응답 및 오류 메시지를 반환하고 응답에 `Cache-Control: no-store`를 설정한다.

## 8. 개발 작업 시 지켜야 할 사항

- 기존 `Pos` 클라이언트 경계와 서버 모듈의 `server-only` 경계를 유지한다. React 훅과 브라우저 API를 사용해야 할 때 클라이언트 컴포넌트에서 처리한다.
- Route Handler에는 요청 처리에 필요한 최소한의 코드만 두고, 공통 업무 규칙은 `src/lib/`, DB 접근은 `src/lib/supabase/server.ts`에서 관리한다.
- 메뉴 ID, 테이블 수, 인원 제한 및 상태 변경 시 TypeScript 상수, Zod, SQL 제약과 트리거, 화면 배치와 단축키, 기존 기록의 호환성, 테스트까지 확인한다.
- DB 스키마 변경은 이미 적용된 마이그레이션 이후의 새 타임스탬프 SQL 파일로 추가한다. 운영 DB 변경과 쓰기 테스트 전에 연결 대상을 확인한다.
- UI는 한국어, Pretendard, 주황색 주요 액션, 기존 테이블 배치/주방 카드와 shadcn/ui·ReUI 구성 요소를 유지한다. 색상뿐 아니라 상태 텍스트와 접근 가능한 이름도 제공한다. PC 키보드와 태블릿 터치를 모두 고려한다.
- 결제 및 주문 전송은 `LoadingButton`과 `busy` 상태로 중복 동작을 제한한다. 최신 커밋의 결제 완료 팝업은 `결제 완료`, `주문이 완료되었습니다`, `확인`으로 간결하게 구성되어 있다.

## 9. 테스트와 확인 방법

```powershell
npm run lint
npm run typecheck
npm test
npm run build
```

`npm run typecheck`는 Next.js Route Handler 등의 라우트 타입을 생성한 후 TypeScript 검사를 수행한다. `npm test`는 메뉴 조합, 테이블·인원 범위, 필수 메뉴 검증, 시간 출력 등의 단위 테스트를 실행한다.

### 카운터·주방 E2E

Playwright 테스트는 Chrome을 사용해 주문 생성 → 수정 → 결제 → 주방 동기화 → 조리 → 퇴실까지 실행한다. 잘못된 요청, 중복 주문, 오래된 요청과 상태 전이 충돌, 통계와 결제 내역까지 검증한다.

활성 주문이 없는 별도 테스트용 Supabase DB를 연결한 서버를 먼저 구동한다. 그 서버의 주소를 지정한 후 아래 명령을 실행한다.

```powershell
$env:POS_E2E_URL = 'http://127.0.0.1:3000'
npm run test:e2e
```

테스트는 실제 주문 변경과 결제 기록 1건을 남긴다. 실패 시 활성 주문이 남을 수도 있으므로 운영 DB에서 실행하지 않는다. UI 변경 후에는 카운터와 주방의 관련 동작을 PC와 태블릿 크기에서 함께 점검한다.

### 문제 확인 순서

| 현상 | 확인할 사항 |
| --- | --- |
| `데이터베이스 연결을 확인해 주세요.` | `.env.local`의 세 변수, 토큰 해시 등록, DB 마이그레이션, `/api/health` 상태 |
| 주방에 주문이 보이지 않음 | 주문 결제 여부, `/api/state`의 `active` 상태, Realtime `pos_signal` publication 및 연결 상태 |
| `다른 화면에서 주문이 변경되었습니다.` | 최신 스냅샷, 주문 상태 및 `If-Match` 버전 확인 후 상세 화면 다시 열기 |
| 태블릿이 PC 서버에 연결되지 않음 | 동일 네트워크, PC의 실제 IPv4, 서버가 수신 중인 포트, 방화벽 |
| Next.js 타입 오류 | 설치 버전 및 `node_modules/next/dist/docs/` 확인, `npm run typecheck` 실행 |

## 10. 인수인계 시점의 상태

- 문서 작성 시작 시 `main`과 `origin/main`이 일치하고 작업 트리가 깨끗했다. 기준 커밋은 `a4713d1`이다.
- 기존 핵심 흐름은 구현된 상태이며, 새로운 기능 요구사항이나 미완료 구현 작업은 이번 인수인계 요청에 별도로 지정되지 않았다.
- 직접 확인한 검증 결과는 린트 통과, 타입 검사 통과, 단위 테스트 13개 통과다.
- `npm run build`는 Windows에서 기존 `.next/static/` 하위 폴더를 삭제하는 단계에 `EPERM` 파일 작업 오류가 발생해 두 번 모두 중단됐다. 애플리케이션의 프로덕션 빌드 성공 여부는 아직 확인되지 않았다. 다음 빌드 전 해당 폴더가 다른 프로세스에서 사용 중인지, 파일 권한과 OneDrive 동기화 상태가 정상인지 확인한다.
- 운영 DB의 실시간 연결 및 실제 주문 E2E는 이번 문서 작성 중 실행하지 않았다. 현재 운영 DB의 마이그레이션 적용 이력은 README에 기반하며 실제 적용 상태는 필요한 작업 시 확인한다.

추가 작업을 시작하는 에이전트는 이 문서와 `AGENTS.md`, `README.md`를 읽은 후 `git status`로 최신 작업 상태를 확인하고, 요청받은 기능에 해당하는 파일부터 수정하면 된다.

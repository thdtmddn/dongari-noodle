# 라면가게 동아리 POS

카운터와 주방이 하나의 Supabase Cloud 프로젝트에서 주문 상태를 공유합니다. Next.js App Router, TypeScript, React, Tailwind CSS, shadcn/ui와 ReUI를 사용합니다.

## 실행

Node.js 26과 npm을 사용합니다. 이 PC에서는 프로젝트 루트의 `.env.local`에 연결 정보를 설정했습니다.

```powershell
npm ci
npm run dev
```

- [카운터](http://localhost:3000/)에서 테이블을 누르거나 숫자 1~8로 선택합니다. 인원은 1~12명이며 ↑와 ↓로 조절할 수 있습니다.
- 라면과 토핑을 고른 후 Ctrl+Enter로 전송합니다. Esc로 창을 닫거나 배치도로 돌아갑니다. 결제 전에는 주문과 인원을 변경할 수 있습니다.
- 결제 완료 버튼은 결제 사실을 기록하며 메뉴별 조리 티켓을 생성합니다. [주방](http://localhost:3000/kitchen)에서 각 라면 메뉴마다 조리 시작과 완료를 처리할 수 있으며, 테이블의 모든 메뉴가 조리 완료되면 식사 중으로 바뀌고 식사 시간이 흐르기 시작합니다. 카운터에서 퇴실을 확인하면 테이블이 비워집니다.
- 최근 결제 30건과 전체 기록의 구간별 평균을 표시합니다. 각 구간은 종료 시각이 기록됐을 때 집계합니다.
- 태블릿에서 접속하려면 같은 네트워크에 있는 서버 PC의 주소와 포트를 사용합니다. 앱과 주문 API는 로그인 없이 동작하므로 운영 기기만 접근할 수 있는 네트워크에서 실행하세요.

## 클라우드 연결

현재 연결된 DB에 초기 마이그레이션이 적용되어 있습니다. 새 Supabase 프로젝트를 사용하는 경우 다음 순서로 설정합니다.

1. Supabase SQL Editor에서 `supabase/migrations`의 SQL을 시간순으로 실행합니다.
2. `.env.example`을 `.env.local`로 복사한 뒤 프로젝트 URL과 Publishable Key를 채웁니다. 아래 명령을 한 번 실행하면 서버 토큰이 파일에 저장되고 등록용 해시만 출력됩니다.

```powershell
node -e "const c=require('node:crypto'),fs=require('node:fs');const t=c.randomBytes(32).toString('hex');const file='.env.local';const env=fs.readFileSync(file,'utf8');if(!/^POS_SERVER_TOKEN=\r?$/m.test(env))throw Error('Check token field');fs.writeFileSync(file,env.replace(/^POS_SERVER_TOKEN=/m,'POS_SERVER_TOKEN='+t));console.log(c.createHash('sha256').update(t).digest('hex'))"
```

3. SQL Editor에서 아래 값에 출력된 해시를 넣고 실행합니다.

```sql
insert into pos_private.server_keys(digest) values ('여기에_64자리_해시');
```

4. 서버를 시작하고 `/api/health`에서 `{"ok":true}` 응답을 확인합니다. 서버를 옮길 때는 세 환경 변수를 함께 설정합니다. `POS_SERVER_TOKEN`은 서버 전용이며 브라우저에 노출하거나 Git에 올리지 않습니다.

## 구조와 동기화

- `src/app`에 페이지와 API, `src/features`에 카운터·주문·주방 UI, `src/components`에 공통 컴포넌트가 있습니다.
- `src/lib/supabase/server.ts`에서 주문 API와 DB를 연결합니다. 주문과 점유 세션의 ID는 같습니다. 결제 시 `pos_order_items`에 메뉴별 항목이 생성되고, 주방은 `POST /api/items/[id]/[action]`으로 각 메뉴의 조리 시작·완료를 처리합니다. 모든 메뉴가 완료되면 테이블이 `dining` 상태로 전환됩니다.
- `src/hooks/use-pos.ts`에서 Supabase Realtime으로 `pos_signal` 변경을 구독하고 `/api/state`를 다시 조회합니다. 연결 중에는 15초, 연결이 끊기면 3초마다 상태를 확인합니다. 주문 입력 초안은 기기에 유지됩니다.

## 검증

```powershell
npm run lint
npm run typecheck
npm test
npm run build
npm start
```

Chrome으로 실제 주문을 생성하는 Playwright 테스트는 활성 주문이 없는 별도 테스트용 DB에 연결한 서버에서 실행합니다. 종료 후 결제 기록 한 건이 남습니다.

```powershell
$env:POS_E2E_URL = 'http://127.0.0.1:3000'
npm run test:e2e
```

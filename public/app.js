const app = document.querySelector('#app');
const isKitchenRoute = window.location.pathname === '/kitchen';
document.title = isKitchenRoute ? '라면가게 · 주방' : '라면가게 · 카운터';
const state = {
  menu: { ramen: [], toppings: [] },
  tableCount: 8,
  maxGuests: 12,
  active: [],
  history: [],
  metrics: null,
  screen: isKitchenRoute ? 'kitchen' : 'floor',
  modal: null,
  tableNumber: null,
  guestCount: 2,
  selections: [],
  editingId: null,
  selectedOrder: null,
  focusOrder: false,
  focusTable: false,
  error: '',
  busy: false
};

const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[char]));
const pad = value => String(value).padStart(2, '0');
const timeLabel = iso => {
  if (!iso) return '';
  const d = new Date(iso);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const dateLabel = iso => {
  const d = new Date(iso);
  return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())} ${timeLabel(iso)}`;
};
const currentDate = () => new Intl.DateTimeFormat('ko-KR', {
  month: 'long', day: 'numeric', weekday: 'long'
}).format(new Date());
const legacyNames = {
  shin: '신라면', jin: '진라면', neoguri: '너구리', chapagetti: '짜파게티', buldak: '불닭볶음면',
  egg: '계란', dumpling: '만두'
};
const itemName = (kind, id) => state.menu[kind].find(item => item.id === id)?.name || legacyNames[id] || id;
const activeFor = number => state.active.find(order => order.tableNumber === number);
const statusNames = { pending: '결제 대기', awaiting_cook: '조리 대기 중', cooking: '조리 중', dining: '식사 중' };
const elapsedSeconds = iso => Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
const elapsedLabel = iso => {
  if (!iso) return '';
  const seconds = elapsedSeconds(iso);
  const minutes = Math.floor(seconds / 60);
  return minutes >= 60
    ? `${Math.floor(minutes / 60)}시간 ${minutes % 60}분 ${seconds % 60}초`
    : `${minutes}분 ${seconds % 60}초`;
};
const elapsedClock = iso => {
  const seconds = elapsedSeconds(iso);
  const minutes = Math.floor(seconds / 60);
  return minutes >= 60
    ? `${Math.floor(minutes / 60)}:${pad(minutes % 60)}:${pad(seconds % 60)}`
    : `${pad(minutes)}:${pad(seconds % 60)}`;
};
const elapsedMarkup = (iso, compact = false) => `<span data-elapsed-start="${escapeHtml(iso)}" data-elapsed-style="${compact ? 'compact' : 'full'}" aria-live="off">${compact ? elapsedClock(iso) : elapsedLabel(iso)}</span>`;
const averageLabel = seconds => {
  if (seconds === null || seconds === undefined) return '기록 없음';
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = seconds % 60;
  return hours ? `${hours}시간 ${minutes}분 ${rest}초` : minutes ? `${minutes}분 ${rest}초` : `${rest}초`;
};

function averageCard(label, metric) {
  return `<div class="average-card"><small>${label}</small><strong>${averageLabel(metric?.averageSeconds)}</strong><span>${metric?.count || 0}건 기준</span></div>`;
}

async function request(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...options.headers }
  });
  let body;
  try { body = await response.json(); } catch { body = {}; }
  if (!response.ok) throw new Error(body.error || '요청을 처리하지 못했습니다.');
  return body;
}

let latestSnapshot;
let refreshQueue = Promise.resolve();

function refresh({ renderNow = true } = {}) {
  // Serialize reads so a slower response cannot overwrite newer state.
  const task = refreshQueue.then(async () => {
    if (renderNow && state.busy) return false;
    const data = await request('/api/state', { signal: AbortSignal.timeout(12000) });
    if (renderNow && state.busy) return false;
    const snapshot = JSON.stringify(data);
    const changed = snapshot !== latestSnapshot;
    latestSnapshot = snapshot;
    state.menu = data.menu;
    state.tableCount = data.tableCount;
    state.maxGuests = data.maxGuests;
    state.active = data.active;
    state.history = data.history;
    state.metrics = data.metrics;
    if (['waiting', 'table-status', 'depart-confirm'].includes(state.modal) && state.selectedOrder) {
      state.selectedOrder = state.active.find(order => order.id === state.selectedOrder.id) || null;
      if (!state.selectedOrder) state.modal = null;
      else if (state.modal === 'waiting' && state.selectedOrder.status !== 'pending') state.modal = 'table-status';
    }
    // The order form is a local draft. Keep its controls and focus intact.
    if (renderNow && changed && state.screen !== 'order') render();
    return true;
  });
  refreshQueue = task.catch(() => {});
  return task;
}

function floorTable(number) {
  const order = activeFor(number);
  return `<div class="table-tile table-${number} ${order ? `is-${order.status}` : ''}">
    <button class="table-main" type="button" data-action="table" data-table="${number}" aria-label="테이블 ${number}, ${order ? statusNames[order.status] : '비어 있음'}">
      <span class="table-kicker">TABLE</span>
      <span class="table-number">${pad(number)}</span>
      <span class="table-state"><span class="status-dot"></span>${order ? order.status === 'dining' ? '식사 중' : `${statusNames[order.status]} · ${order.guestCount}명` : '비어 있음'}</span>
    </button>
    ${order?.status === 'dining' ? `<span class="table-timer" aria-label="테이블 점유 시간">${elapsedMarkup(order.diningStartedAt, true)}</span>` : ''}
    ${order?.status === 'dining' ? `<button class="depart-inline" type="button" data-action="confirm-depart" data-table="${number}" aria-label="테이블 ${number} 퇴실">퇴실</button>` : ''}
  </div>`;
}

function floorScreen() {
  const busyCount = state.active.length;
  return `<div class="workspace">
    <div class="floor-column">
      <div class="section-heading">
        <div><p class="eyebrow">FLOOR PLAN</p><h1>카운터</h1><p class="section-subtitle">테이블을 누르거나 숫자 1–8로 선택하세요.</p></div>
        <div class="floor-stats" aria-label="테이블 이용 통계">
          <div class="occupancy"><strong>${busyCount}<span> / ${state.tableCount}</span></strong><small>이용 중인 테이블</small></div>
          ${averageCard('조리 대기 ~ 조리 완료 평균 시간', state.metrics?.waitToComplete)}
          ${averageCard('조리 중 ~ 조리 완료 평균 시간', state.metrics?.cookingToComplete)}
          ${averageCard('조리 대기 ~ 퇴실 평균 시간', state.metrics?.waitToDeparture)}
        </div>
      </div>
      <div class="floor-area" aria-label="가게 테이블 배치도">
        <div class="entrance"><span class="entrance-mark"></span>입구</div>
        <div class="floor-inner">
          <div class="door-label">문</div>
          <div class="table-grid">${Array.from({ length: state.tableCount }, (_, i) => floorTable(i + 1)).join('')}</div>
          <div class="kitchen"><span>조리 공간</span><small>KITCHEN</small></div>
        </div>
        <div class="floor-footer"><span><i class="legend-dot empty"></i> 비어 있음</span><span><i class="legend-dot pending"></i> 결제 대기</span><span><i class="legend-dot awaiting"></i> 조리 대기</span><span><i class="legend-dot cooking"></i> 조리 중</span><span><i class="legend-dot dining"></i> 식사 중</span></div>
      </div>
    </div>
    <aside class="status-panel" aria-label="테이블 상태">
      <div class="status-header"><p class="eyebrow">LIVE STATUS</p><h2>테이블 현황</h2><p>카운터에서 한눈에 확인하세요.</p></div>
      <div class="status-list">${Array.from({ length: state.tableCount }, (_, i) => {
        const number = i + 1;
        const order = activeFor(number);
        return `<button class="status-row" type="button" data-action="table" data-table="${number}">
          <span class="status-table-number">${pad(number)}</span>
          <span class="status-row-copy"><strong>테이블 ${number}</strong><small>${order ? `${order.guestCount}명 · ${order.status === 'dining' ? `점유 ${elapsedMarkup(order.diningStartedAt)}` : `${timeLabel(order.createdAt)} 주문`}` : '새 주문을 받을 수 있어요'}</small></span>
          <span class="status-badge ${order?.status || ''}">${order ? statusNames[order.status] : '비어 있음'}</span>
        </button>`;
      }).join('')}</div>
      <button class="history-button" type="button" data-action="history"><span>결제 내역</span><span>최근 ${state.history.length}건</span></button>
    </aside>
  </div>`;
}

function kitchenScreen() {
  const queue = state.active.filter(order => ['awaiting_cook', 'cooking'].includes(order.status));
  return `<div class="kitchen-screen"><div class="order-hero"><div><p class="eyebrow">KITCHEN</p><h1>주방 화면</h1><p>결제가 끝난 주문의 조리 상태를 관리합니다.</p></div><span class="order-table-chip">대기 ${queue.filter(o => o.status === 'awaiting_cook').length} · 조리 중 ${queue.filter(o => o.status === 'cooking').length}</span></div>
    ${queue.length ? `<div class="kitchen-queue">${queue.map(order => `<article class="kitchen-card ${order.status}"><div class="kitchen-card-head"><div><p class="eyebrow">TABLE ${pad(order.tableNumber)}</p><h2>테이블 ${order.tableNumber}</h2><small>${order.guestCount}명 · 결제 ${timeLabel(order.paidAt)}</small></div><span class="status-badge ${order.status}">${statusNames[order.status]}</span></div>${kitchenOrderSummary(order)}<button class="primary-button full" type="button" data-action="${order.status === 'awaiting_cook' ? 'start-cooking' : 'complete-cooking'}" data-session="${order.sessionId}">${order.status === 'awaiting_cook' ? '조리 시작' : '조리 완료'}</button></article>`).join('')}</div>` : '<div class="kitchen-empty"><strong>조리할 주문이 없습니다</strong><p>결제 완료된 주문이 여기에 표시됩니다.</p></div>'}
  </div>`;
}

function kitchenOrderSummary(order) {
  return `<div class="kitchen-menu-list">${order.selections.map((person, index) => `<div class="kitchen-guest">
    <p class="kitchen-guest-label">고객 ${index + 1}</p>
    <div class="kitchen-menu-item"><span>라면</span><strong>${escapeHtml(itemName('ramen', person.ramen))}</strong></div>
    <div class="kitchen-menu-item"><span>토핑</span><strong>${person.topping === 'none' ? '없음' : escapeHtml(itemName('toppings', person.topping))}</strong></div>
  </div>`).join('')}</div>`;
}

function personCard(person, index) {
  return `<article class="person-card">
    <div class="person-heading"><span class="person-index">${pad(index + 1)}</span><div><p class="eyebrow">GUEST ${pad(index + 1)}</p><h3>고객 ${index + 1}</h3></div></div>
    <div class="selection-grid">
      <label class="field"><span>라면 <em>필수</em></span><span class="select-wrap"><select data-person="${index}" data-field="ramen" aria-label="고객 ${index + 1} 라면">
        <option value="">라면을 선택해 주세요</option>${state.menu.ramen.map(item => `<option value="${escapeHtml(item.id)}" ${person.ramen === item.id ? 'selected' : ''}>${escapeHtml(item.name)}</option>`).join('')}
      </select></span></label>
      <label class="field"><span>토핑</span><span class="select-wrap"><select data-person="${index}" data-field="topping" aria-label="고객 ${index + 1} 토핑">
        ${state.menu.toppings.map(item => `<option value="${escapeHtml(item.id)}" ${person.topping === item.id ? 'selected' : ''}>${escapeHtml(item.name)}</option>`).join('')}
      </select></span></label>
    </div>
  </article>`;
}

function orderScreen() {
  const completed = state.selections.filter(person => person.ramen).length;
  return `<div class="order-layout">
    <div class="order-topline"><button class="text-button" type="button" data-action="back">← 테이블 배치로</button><span>테이블 ${pad(state.tableNumber)} · ${state.editingId ? '주문 변경' : '새 주문'}</span></div>
    <div class="order-hero"><div><p class="eyebrow">TAKE ORDER</p><h1>주문 받기</h1><p>고객마다 라면과 토핑을 선택해 주세요.</p></div><span class="order-table-chip">TABLE ${pad(state.tableNumber)}</span></div>
    <div class="order-body"><div class="order-list-heading"><div><h2>인원별 메뉴</h2><p>${completed} / ${state.guestCount}명 선택 완료</p></div>
      <div class="guest-adjust"><span>인원</span><button type="button" data-action="decrease" aria-label="인원 줄이기" ${state.guestCount <= 1 ? 'disabled' : ''}>−</button><strong>${state.guestCount}명</strong><button type="button" data-action="increase" aria-label="인원 늘리기" ${state.guestCount >= state.maxGuests ? 'disabled' : ''}>+</button></div></div>
      <div class="person-list">${state.selections.map(personCard).join('')}</div>
    </div>
    <div class="order-actions"><p>Esc: 테이블 화면 · Ctrl+Enter: 보내기</p><button class="primary-button" type="button" data-action="send" ${state.busy ? 'disabled' : ''}>${state.busy ? '처리 중...' : state.editingId ? '변경 내용 보내기' : '보내기'}</button></div>
  </div>`;
}

function orderSummary(order) {
  return `<div class="order-summary">${order.selections.map((person, i) => `<div class="summary-line"><span>고객 ${i + 1}</span><strong>${escapeHtml(itemName('ramen', person.ramen))}</strong><small>${person.topping === 'none' ? '토핑 없음' : escapeHtml(itemName('toppings', person.topping))}</small></div>`).join('')}</div>`;
}

function modalContent() {
  if (state.modal === 'guests') return `<div class="dialog-backdrop" data-action="dismiss"><section class="dialog guest-dialog" role="dialog" aria-modal="true" aria-labelledby="dialog-title">
    <button class="close-button" type="button" data-action="dismiss" aria-label="닫기">×</button><p class="eyebrow">TABLE ${pad(state.tableNumber)}</p><h2 id="dialog-title">몇 분이 앉으셨나요?</h2><p class="dialog-description">인원을 정하면 고객별 주문을 입력할 수 있습니다.</p>
    <div class="guest-picker"><button type="button" data-action="decrease" aria-label="인원 줄이기" ${state.guestCount <= 1 ? 'disabled' : ''}>−</button><strong>${state.guestCount}<small>명</small></strong><button type="button" data-action="increase" aria-label="인원 늘리기" ${state.guestCount >= state.maxGuests ? 'disabled' : ''}>+</button></div>
    <p class="guest-range">1명부터 ${state.maxGuests}명까지 선택할 수 있어요.</p><button class="primary-button full" type="button" data-action="next">다음</button>
  </section></div>`;
  if (state.modal === 'waiting' && state.selectedOrder) {
    const order = state.selectedOrder;
    return `<div class="dialog-backdrop" data-action="dismiss"><section class="dialog waiting-dialog" role="dialog" aria-modal="true" aria-labelledby="dialog-title">
      <button class="close-button" type="button" data-action="dismiss" aria-label="닫기">×</button><div class="waiting-icon">◷</div><p class="eyebrow">TABLE ${pad(order.tableNumber)} · ${order.guestCount}명</p><h2 id="dialog-title">결제 대기중...</h2><p class="dialog-description">주문을 확인하고 결제가 끝나면 완료해 주세요.</p>
      ${orderSummary(order)}<div class="dialog-actions"><button class="secondary-button" type="button" data-action="edit">주문 변경</button><button class="primary-button" type="button" data-action="pay" ${state.busy ? 'disabled' : ''}>${state.busy ? '처리 중...' : '결제 완료'}</button></div>
    </section></div>`;
  }
  if (state.modal === 'table-status' && state.selectedOrder) {
    const order = state.selectedOrder;
    return `<div class="dialog-backdrop" data-action="dismiss"><section class="dialog" role="dialog" aria-modal="true" aria-labelledby="dialog-title">
      <button class="close-button" type="button" data-action="dismiss" aria-label="닫기">×</button><p class="eyebrow">TABLE ${pad(order.tableNumber)} · ${order.guestCount}명</p><h2 id="dialog-title">${statusNames[order.status]}</h2><p class="dialog-description">${order.status === 'dining' ? `식사 시작 ${timeLabel(order.diningStartedAt)} · 점유 ${elapsedMarkup(order.diningStartedAt)}` : order.status === 'awaiting_cook' ? '주방에서 조리 시작을 기다리고 있습니다.' : '주방에서 조리하고 있습니다.'}</p>
      ${orderSummary(order)}${order.status === 'dining' ? `<button class="primary-button full" type="button" data-action="confirm-depart" data-table="${order.tableNumber}">퇴실</button>` : ''}
    </section></div>`;
  }
  if (state.modal === 'depart-confirm' && state.selectedOrder) {
    const order = state.selectedOrder;
    return `<div class="dialog-backdrop" data-action="cancel-depart"><section class="dialog confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="dialog-title">
      <p class="eyebrow">TABLE ${pad(order.tableNumber)}</p><h2 id="dialog-title">정말 퇴실처리 하시겠습니까?</h2>
      <p class="dialog-description">퇴실 처리하면 테이블 ${order.tableNumber}이 비어 있음으로 바뀝니다.</p>
      <div class="dialog-actions"><button class="secondary-button" type="button" data-action="cancel-depart">취소</button><button class="primary-button" type="button" data-action="depart" data-session="${order.sessionId}">퇴실 처리</button></div>
    </section></div>`;
  }
  if (state.modal === 'receipt' && state.selectedOrder) {
    const order = state.selectedOrder;
    return `<div class="dialog-backdrop" data-action="dismiss"><section class="dialog" role="dialog" aria-modal="true" aria-labelledby="dialog-title">
      <div class="success-icon">✓</div><p class="eyebrow">PAYMENT COMPLETE</p><h2 id="dialog-title">결제 완료</h2><p class="dialog-description">테이블 ${order.tableNumber} 주문이 저장되고 조리 대기 중으로 바뀌었습니다.<br>${dateLabel(order.paidAt)}</p>
      ${orderSummary(order)}<button class="primary-button full" type="button" data-action="dismiss">확인</button>
    </section></div>`;
  }
  if (state.modal === 'history') return `<div class="dialog-backdrop" data-action="dismiss"><section class="dialog history-dialog" role="dialog" aria-modal="true" aria-labelledby="dialog-title">
    <button class="close-button" type="button" data-action="dismiss" aria-label="닫기">×</button><p class="eyebrow">RECENT PAYMENTS</p><h2 id="dialog-title">결제 내역</h2><p class="dialog-description">최근 결제 완료 주문 30건입니다.</p>
    <div class="history-list">${state.history.length ? state.history.map(order => `<details class="history-item"><summary><strong>테이블 ${order.tableNumber}</strong><span>${order.guestCount}명 · ${dateLabel(order.paidAt)}</span></summary>${orderSummary(order)}</details>`).join('') : '<p class="empty-history">아직 결제 완료된 주문이 없습니다.</p>'}</div>
  </section></div>`;
  return '';
}

function render() {
  app.innerHTML = `<div class="app-shell ${isKitchenRoute ? 'kitchen-app' : 'counter-app'}"><header class="topbar"><div class="brand"><div class="brand-mark">麺</div><div><strong>라면가게</strong><small>CLUB POS</small></div></div><div class="topbar-right"><span class="today">${currentDate()}</span><span class="counter-label">${isKitchenRoute ? 'KITCHEN' : 'COUNTER'}</span></div></header>
    <main>${isKitchenRoute ? kitchenScreen() : state.screen === 'floor' ? floorScreen() : orderScreen()}</main><footer class="app-footer">라면가게 동아리 <span>${isKitchenRoute ? 'KITCHEN SYSTEM' : 'COUNTER SYSTEM'}</span></footer>
    ${state.error ? `<div class="toast" role="alert">${escapeHtml(state.error)}<button type="button" data-action="clear-error" aria-label="알림 닫기">×</button></div>` : ''}
    ${modalContent()}</div>`;
  if (state.modal) app.querySelector(state.modal === 'guests' ? '[data-action="next"]' : '.dialog button:not([disabled])')?.focus();
  else if (state.focusOrder) {
    (app.querySelector('select[data-field="ramen"] option[value=""]:checked')?.parentElement || app.querySelector('select[data-field="ramen"]'))?.focus();
    state.focusOrder = false;
  } else if (state.focusTable) {
    app.querySelector(`[data-action="table"][data-table="${state.tableNumber}"]`)?.focus();
    state.focusTable = false;
  }
}

function setGuestCount(count) {
  state.guestCount = Math.max(1, Math.min(state.maxGuests, count));
  if (state.screen === 'order') {
    while (state.selections.length < state.guestCount) state.selections.push({ ramen: '', topping: 'none' });
    state.selections.length = state.guestCount;
  }
  render();
}

function showError(message) {
  state.error = message;
  render();
}

async function sendOrder() {
  if (state.selections.some(person => !person.ramen)) {
    showError('모든 고객의 라면을 선택해 주세요.');
    app.querySelector('select[data-field="ramen"]:has(option[value=""]:checked)')?.focus();
    return;
  }
  state.busy = true;
  state.error = '';
  render();
  try {
    const body = JSON.stringify({ tableNumber: state.tableNumber, guestCount: state.guestCount, selections: state.selections });
    const result = await request(state.editingId ? `/api/orders/${state.editingId}` : '/api/orders', {
      method: state.editingId ? 'PATCH' : 'POST', body
    });
    await refresh({ renderNow: false });
    state.selectedOrder = result.order;
    state.screen = 'floor';
    state.modal = 'waiting';
    state.editingId = null;
  } catch (error) {
    state.error = error.message;
  } finally {
    state.busy = false;
    render();
  }
}

async function payOrder() {
  if (!state.selectedOrder || state.busy) return;
  state.busy = true;
  render();
  try {
    const result = await request(`/api/orders/${state.selectedOrder.id}/pay`, { method: 'POST' });
    await refresh({ renderNow: false });
    state.selectedOrder = result.order;
    state.modal = 'receipt';
  } catch (error) {
    state.error = error.message;
  } finally {
    state.busy = false;
    render();
  }
}

async function transitionSession(sessionId, action) {
  state.busy = true;
  render();
  try {
    await request(`/api/sessions/${sessionId}/${action}`, { method: 'POST' });
    state.modal = null;
    state.selectedOrder = null;
    await refresh({ renderNow: false });
  } catch (error) {
    state.error = error.message;
    await refresh({ renderNow: false }).catch(() => {});
  } finally {
    state.busy = false;
    render();
  }
}

app.addEventListener('change', event => {
  const select = event.target.closest('select[data-person]');
  if (!select) return;
  state.selections[Number(select.dataset.person)][select.dataset.field] = select.value;
  const completed = state.selections.filter(person => person.ramen).length;
  const progress = app.querySelector('.order-list-heading p');
  if (progress) progress.textContent = `${completed} / ${state.guestCount}명 선택 완료`;
});

app.addEventListener('click', async event => {
  const actionEl = event.target.closest('[data-action]');
  if (!actionEl || state.busy) return;
  if (actionEl.classList.contains('dialog-backdrop') && event.target !== actionEl) return;
  const action = actionEl.dataset.action;
  if (action === 'table') {
    const number = Number(actionEl.dataset.table);
    state.tableNumber = number;
    state.selectedOrder = activeFor(number) || null;
    state.guestCount = 2;
    state.modal = state.selectedOrder ? state.selectedOrder.status === 'pending' ? 'waiting' : 'table-status' : 'guests';
  } else if (action === 'decrease') return setGuestCount(state.guestCount - 1);
  else if (action === 'increase') return setGuestCount(state.guestCount + 1);
  else if (action === 'next') {
    state.selections = Array.from({ length: state.guestCount }, () => ({ ramen: '', topping: 'none' }));
    state.editingId = null;
    state.screen = 'order';
    state.modal = null;
    state.focusOrder = true;
  } else if (action === 'send') return sendOrder();
  else if (action === 'edit' && state.selectedOrder) {
    state.tableNumber = state.selectedOrder.tableNumber;
    state.guestCount = state.selectedOrder.guestCount;
    state.selections = state.selectedOrder.selections.map(person => ({
      ramen: state.menu.ramen.some(item => item.id === person.ramen) ? person.ramen : '',
      topping: state.menu.toppings.some(item => item.id === person.topping) ? person.topping : 'none'
    }));
    state.editingId = state.selectedOrder.id;
    state.screen = 'order';
    state.modal = null;
    state.focusOrder = true;
  } else if (action === 'pay') return payOrder();
  else if (action === 'start-cooking') return transitionSession(actionEl.dataset.session, 'start');
  else if (action === 'complete-cooking') return transitionSession(actionEl.dataset.session, 'complete');
  else if (action === 'confirm-depart') {
    const order = activeFor(Number(actionEl.dataset.table));
    if (!order || order.status !== 'dining') return showError('식사 중인 테이블만 퇴실 처리할 수 있습니다.');
    state.selectedOrder = order;
    state.modal = 'depart-confirm';
  }
  else if (action === 'depart') return transitionSession(actionEl.dataset.session, 'depart');
  else if (action === 'cancel-depart') state.modal = null;
  else if (action === 'back' || action === 'dismiss') {
    state.screen = 'floor';
    state.modal = null;
    state.editingId = null;
    state.error = '';
  } else if (action === 'history') state.modal = 'history';
  else if (action === 'clear-error') state.error = '';
  render();
});

document.addEventListener('keydown', event => {
  if (state.busy) return;
  if (event.key === 'Escape') {
    if (state.modal) {
      event.preventDefault();
      state.modal = null;
      state.error = '';
      state.focusTable = state.screen === 'floor' && state.tableNumber !== null;
      render();
    } else if (state.screen === 'order') {
      event.preventDefault();
      state.screen = 'floor';
      state.editingId = null;
      state.error = '';
      state.focusTable = true;
      render();
    }
    return;
  }
  if (state.modal) {
    if (state.modal === 'guests' && ['ArrowUp', 'ArrowDown'].includes(event.key)) {
      event.preventDefault();
      setGuestCount(state.guestCount + (event.key === 'ArrowUp' ? 1 : -1));
      return;
    }
    if (event.key === 'Tab') {
      const focusable = [...app.querySelectorAll('.dialog button:not([disabled]), .dialog select, .dialog input, .dialog summary')];
      const first = focusable[0];
      const last = focusable.at(-1);
      if (!first) return;
      if (event.shiftKey && (document.activeElement === first || !focusable.includes(document.activeElement))) {
        event.preventDefault(); last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !focusable.includes(document.activeElement))) {
        event.preventDefault(); first.focus();
      }
    }
    return;
  }
  if (state.screen === 'order' && event.key === 'Enter' && event.ctrlKey) {
    event.preventDefault();
    sendOrder();
    return;
  }
  const editable = event.target.closest('input, select, textarea, [contenteditable="true"]');
  if (!isKitchenRoute && state.screen === 'floor' && !editable && !event.ctrlKey && !event.altKey && !event.metaKey && /^[1-8]$/.test(event.key)) {
    event.preventDefault();
    app.querySelector(`[data-action="table"][data-table="${event.key}"]`)?.click();
  }
});

let syncTimer;
let syncPending = false;
let syncing = false;
let connectionError = '';

function queueSync(delay = 0) {
  syncPending = true;
  if (syncing || syncTimer !== undefined) return;
  syncTimer = setTimeout(async () => {
    syncTimer = undefined;
    if (state.busy) return queueSync(100);
    syncing = true;
    syncPending = false;
    let retryDelay = 0;
    try {
      if (!await refresh()) syncPending = true;
      else if (connectionError) {
        if (state.error === connectionError) {
          state.error = '';
          if (state.screen !== 'order') render();
        }
        connectionError = '';
      }
    } catch (error) {
      if (latestSnapshot === undefined && !connectionError) {
        connectionError = `서버에 연결할 수 없습니다: ${error.message}`;
        showError(connectionError);
      }
      syncPending = true;
      retryDelay = 3000;
    } finally {
      syncing = false;
      if (syncPending) queueSync(retryDelay);
    }
  }, delay);
}

const events = typeof EventSource === 'function' ? new EventSource('/api/events') : null;
events?.addEventListener('message', () => queueSync());
events?.addEventListener('error', () => queueSync());
window.addEventListener('online', () => queueSync());
window.addEventListener('pageshow', () => queueSync());
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) queueSync();
});
queueSync();

setInterval(() => {
  for (const element of app.querySelectorAll('[data-elapsed-start]')) {
    element.textContent = element.dataset.elapsedStyle === 'compact'
      ? elapsedClock(element.dataset.elapsedStart)
      : elapsedLabel(element.dataset.elapsedStart);
  }
}, 1000);
setInterval(() => {
  if (!events || events.readyState !== EventSource.OPEN) queueSync();
}, 3000);
// Reconcile even when a proxy leaves a quiet connection open.
setInterval(() => {
  if (events && events.readyState === EventSource.OPEN) queueSync();
}, 15000);

(() => {
  'use strict';
  const byId = id => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  const endpoint = window.INSPECTION_API;
  const demo = !endpoint && params.get('demo') === '1';
  const previewEquipment = [
    { code: 'DEMO-01', name: '프레스 예시', line: '실습 라인', cycle: '매일', owner: '실습 담당', last: '', revision: '1',
      items: [{ id: '1', name: '유압 압력', standard: '150~170 bar' }, { id: '2', name: '안전 커버 체결', standard: '이상 없음' }, { id: '3', name: '비상 정지 버튼', standard: '정상 작동' }] },
    { code: 'DEMO-02', name: '컨베이어 예시', line: '실습 라인', cycle: '주 1회', owner: '실습 담당', last: '', revision: '1',
      items: [{ id: '1', name: '벨트 장력', standard: '처짐 10mm 이하' }, { id: '2', name: '이상 소음', standard: '없음' }] },
    { code: 'DEMO-03', name: '기준 미등록 예시', line: '실습 라인', cycle: '주 1회', owner: '실습 담당', last: '', revision: '1', items: [] }
  ];
  let key = '';
  let equipment = [];
  let asset;
  let currentView = 'form';
  let historySequence = 0;
  let lastAttempt;
  let busy = false;
  const previewRecords = [];

  function element(tag, value, className) {
    const item = document.createElement(tag);
    if (value) item.textContent = value;
    if (className) item.className = className;
    return item;
  }

  function feedback(id, text = '', error = false) {
    const item = byId(id);
    item.textContent = text;
    item.classList.toggle('error', error);
  }

  function today() {
    return new Intl.DateTimeFormat('sv-SE', {
      timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit'
    }).format(new Date());
  }

  async function request(action, values = {}) {
    if (demo) {
      if (action === 'catalog') return { equipment: previewEquipment };
      if (action === 'history') {
        return { records: previewRecords.filter(row => !values.equipment || values.equipment === row.equipment).slice(0, 30) };
      }
      const result = values.answers.some(answer => answer.status === '이상') ? '이상' : '정상';
      previewRecords.unshift({
        id: values.requestId, equipment: asset.code, name: asset.name, date: values.day, inspector: values.inspector,
        result, note: values.note, items: asset.items.map((item, index) => ({ ...item, status: values.answers[index].status }))
      });
      return { result };
    }
    let response;
    try {
      response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
        credentials: 'omit',
        body: JSON.stringify({ action, key, ...values }),
        signal: AbortSignal.timeout(25000)
      });
    } catch {
      throw new Error('서버에 연결하지 못했습니다. 연결 상태를 확인한 후 다시 시도해 주세요.');
    }
    if (!response.ok) throw new Error('서버 응답을 확인할 수 없습니다.');
    let data;
    try { data = await response.json(); } catch { throw new Error('Apps Script 웹 앱 주소와 배포 상태를 확인해 주세요.'); }
    if (!data.ok) {
      const error = new Error(data.message || '요청을 처리하지 못했습니다.');
      error.code = data.code;
      throw error;
    }
    return data;
  }

  function updateDetails() {
    const details = element('dl', '', 'details');
    for (const [label, value] of [['라인', asset.line], ['점검 주기', asset.cycle], ['담당자', asset.owner], ['최근 점검일', asset.last]]) {
      const row = element('div');
      row.append(element('dt', label), element('dd', value || '—'));
      details.append(row);
    }
    byId('equipment-details').replaceChildren(details);
  }

  function selectEquipment() {
    asset = equipment.find(item => item.code === byId('equipment').value);
    if (!asset) return;
    const url = new URL(location.href);
    url.searchParams.set('equipment', asset.code);
    if (location.protocol !== 'file:') history.replaceState(null, '', url);
    lastAttempt = undefined;
    updateDetails();
    byId('copy-link').hidden = demo;
    byId('show-qr').hidden = demo;
    feedback('link-status');
    feedback('save-status');
    byId('day').max = today();
    byId('day').value ||= today();
    byId('note').value = '';
    byId('progress').hidden = !asset.items.length;
    byId('no-items').hidden = Boolean(asset.items.length);
    byId('inspection').hidden = !asset.items.length;
    byId('checks').replaceChildren(...asset.items.map(item => {
      const fieldset = element('fieldset', '', 'check');
      const body = element('div', '', 'check-body');
      const options = element('div', '', 'options');
      for (const status of ['정상', '이상']) {
        const label = element('label', '', status === '이상' ? 'option bad' : 'option');
        const input = element('input');
        Object.assign(input, { type: 'radio', name: 'check-' + item.id, value: status, required: true });
        label.append(input, element('span', status));
        options.append(label);
      }
      body.append(element('p', item.standard, 'criterion'), options);
      fieldset.append(element('legend', item.name), body);
      return fieldset;
    }));
    updateProgress();
    if (currentView === 'history') loadHistory();
  }

  function updateProgress() {
    const checked = [...byId('checks').querySelectorAll('input:checked')];
    byId('progress').textContent = checked.length + ' / ' + asset.items.length + ' 완료';
    const needsNote = checked.some(input => input.value === '이상');
    byId('note').required = needsNote;
    byId('note-rule').textContent = needsNote ? '필수' : '선택';
  }

  async function openWorkspace() {
    const response = await request('catalog');
    equipment = response.equipment;
    if (!equipment.length) throw new Error('등록된 설비가 없습니다.');
    byId('equipment').replaceChildren(...equipment.map(item => new Option(item.code + ' · ' + item.name, item.code)));
    const target = params.get('equipment');
    if (equipment.some(item => item.code === target)) byId('equipment').value = target;
    showView('form');
    selectEquipment();
    if (target && !equipment.some(item => item.code === target)) feedback('link-status', 'QR의 설비코드를 찾지 못했습니다. 설비를 선택해 주세요.', true);
    byId('access').hidden = true;
    byId('workspace').hidden = false;
  }

  function showView(view) {
    currentView = view;
    byId('check-panel').hidden = view !== 'form';
    byId('history-panel').hidden = view !== 'history';
    byId('show-form').setAttribute('aria-pressed', view === 'form');
    byId('show-history').setAttribute('aria-pressed', view === 'history');
    if (view === 'history') loadHistory();
  }

  async function loadHistory() {
    const sequence = ++historySequence;
    const all = byId('history-all').checked;
    const code = all ? '' : asset.code;
    byId('history-desc').textContent = all ? '전체 설비의 최근 30건을 표시합니다.' : code + '의 최근 30건을 표시합니다.';
    byId('records').replaceChildren();
    feedback('history-status', '이력을 불러오는 중입니다.');
    try {
      const { records } = await request('history', { equipment: code });
      if (sequence !== historySequence) return;
      feedback('history-status', records.length ? '' : '저장된 점검 기록이 없습니다.');
      byId('records').replaceChildren(...records.map(record => {
        const details = element('details', '', 'record');
        const summary = element('summary', record.date + ' · ' + record.name + ' · ' + record.inspector);
        summary.append(element('span', record.result, record.result === '이상' ? 'pill issue' : 'pill'));
        const list = element('ul');
        list.append(...record.items.map(item => element('li', item.name + ' · ' + item.standard + ' · ' + item.status)));
        details.append(summary, list);
        if (record.note) details.append(element('p', record.note));
        return details;
      }));
    } catch (error) {
      if (sequence === historySequence) feedback('history-status', error.message, true);
    }
  }

  byId('access-form').addEventListener('submit', async event => {
    event.preventDefault();
    const button = event.submitter;
    button.disabled = true;
    key = byId('access-key').value.trim();
    feedback('access-status', '설비 목록을 불러오는 중입니다.');
    try {
      await openWorkspace();
      byId('access-key').value = '';
      byId('equipment').focus();
    } catch (error) {
      key = '';
      feedback('access-status', error.message, true);
    } finally { button.disabled = false; }
  });

  byId('inspection').addEventListener('submit', async event => {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const values = {
      equipment: asset.code, revision: asset.revision, day: byId('day').value, inspector: byId('inspector').value.trim(),
      note: byId('note').value.trim(), answers: asset.items.map(item => ({ id: item.id, status: form.get('check-' + item.id) }))
    };
    if (!values.inspector || (values.answers.some(answer => answer.status === '이상') && !values.note)) {
      feedback('save-status', '점검자와 필수 조치 내용을 입력해 주세요.', true);
      return;
    }
    const signature = JSON.stringify(values);
    if (!lastAttempt || lastAttempt.signature !== signature) lastAttempt = { signature, id: crypto.randomUUID() };
    busy = true;
    const controls = [...byId('inspection').querySelectorAll('input, textarea, button'), byId('equipment'),
      byId('show-form'), byId('show-history'), byId('logout')];
    controls.forEach(control => { control.disabled = true; });
    feedback('save-status', '기록을 저장하는 중입니다.');
    try {
      const { result } = await request('save', { ...values, requestId: lastAttempt.id });
      asset.last = [asset.last, values.day].sort().pop();
      updateDetails();
      byId('checks').querySelectorAll('input:checked').forEach(input => { input.checked = false; });
      byId('note').value = '';
      updateProgress();
      lastAttempt = undefined;
      feedback('save-status', (demo ? '미리보기 기록 완료' : 'Google 스프레드시트에 저장했습니다.') + ' · ' + result);
      byId('save-status').focus();
    } catch (error) {
      feedback('save-status', error.message, true);
    } finally {
      controls.forEach(control => { control.disabled = false; });
      busy = false;
    }
  });

  byId('equipment').addEventListener('change', selectEquipment);
  byId('checks').addEventListener('change', updateProgress);
  byId('show-form').addEventListener('click', () => showView('form'));
  byId('show-history').addEventListener('click', () => showView('history'));
  byId('history-all').addEventListener('change', loadHistory);
  byId('refresh').addEventListener('click', loadHistory);
  function equipmentLink() {
    const link = new URL(location.pathname, location.origin);
    link.searchParams.set('equipment', asset.code);
    return link.href;
  }

  byId('copy-link').addEventListener('click', async () => {
    const link = equipmentLink();
    try {
      await navigator.clipboard.writeText(link);
      feedback('link-status', '설비 링크를 복사했습니다.');
    } catch { feedback('link-status', link); }
  });
  byId('show-qr').addEventListener('click', () => {
    const qr = window.qrcode(0, 'M');
    qr.addData(equipmentLink());
    qr.make();
    const canvas = byId('qr-image');
    const modules = qr.getModuleCount();
    const cell = 10;
    const quietZone = 4;
    canvas.width = canvas.height = (modules + 2 * quietZone) * cell;
    const context = canvas.getContext('2d');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = '#000';
    for (let row = 0; row < modules; row++) {
      for (let column = 0; column < modules; column++) {
        if (qr.isDark(row, column)) context.fillRect((column + quietZone) * cell, (row + quietZone) * cell, cell, cell);
      }
    }
    byId('qr-name').textContent = asset.code + ' · ' + asset.name;
    byId('qr-download').href = canvas.toDataURL('image/png');
    byId('qr-download').download = asset.code + '-QR.png';
    byId('qr-dialog').showModal();
  });
  byId('logout').addEventListener('click', () => {
    if (demo) { location.href = location.pathname; return; }
    key = '';
    equipment = [];
    asset = undefined;
    historySequence++;
    lastAttempt = undefined;
    byId('inspection').reset();
    for (const id of ['records', 'equipment', 'equipment-details', 'checks']) byId(id).replaceChildren();
    byId('workspace').hidden = true;
    byId('access').hidden = false;
    feedback('access-status');
    byId('access-key').focus();
  });

  if (demo) {
    byId('logout').textContent = '미리보기 종료';
    document.querySelector('.top-label').textContent = '미리보기 · 예시 데이터';
    openWorkspace();
  } else if (!endpoint) {
    document.querySelector('#access-form button').disabled = true;
    byId('access-key').disabled = true;
    byId('preview').hidden = false;
    feedback('access-status', '운영 서버를 연결하면 점검표를 열 수 있습니다.');
  }
})();

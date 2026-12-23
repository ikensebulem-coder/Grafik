const API_HOST = ['script', 'google', 'com'].join('.');
const API_URL = 'https://' + API_HOST + '/macros/s/AKfycbwag-585VTKuWgeUTh7sdOfv5T_qbrm8JtvNSPHMTjX9czIBGqE1xlA2iGfhjODF3Fh/exec';

const isApkApp = /wv\)|Median|GoNative|WebIntoApp/i.test(navigator.userAgent) || window.location.protocol === 'file:';
const EDITOR_KEY_STORAGE = 'grafik_editor_secret_v2', EXPECTED_SECRET = '8482', CACHE_KEY = 'gas_dual_tables_cache_v100', OFFLINE_SNAPSHOT = null;
let editorSecret = '';
try { editorSecret = localStorage.getItem(EDITOR_KEY_STORAGE) || ''; } catch (e) {}
let isViewOnlyMode = (editorSecret !== EXPECTED_SECRET), isForceReadOnly = false;
let isEditEnabled1 = false, isEditEnabled2 = false, isEditEnabled3 = false;
let isVpsArchiveMode = false, activeVpsTab = 'sunday', pendingSecretAction = null;

let cachedData = null, isSyncing = false, mainActiveCol = -1, vpsWeekActiveCol = -1, vpsSunActiveCol = -1;
const expandedArchiveCards = { archive2: {}, archive3: {} };
const colSliderState = {
  table1: { idx: 0, max: 0 },
  table2: { idx: 0, max: 0 },
  table3: { idx: 0, max: 0 }
};
const sliderAnimState = { table1: null, table2: null, table3: null };
const MONTHS_RU = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const DAYS_RU = ['Воскресенье', 'Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота'];

function renderTodayDate() {
  const els = document.querySelectorAll('.today-date-line');
  if (!els.length) return;
  const now = new Date();
  const text = `Сегодня ${now.getDate()} ${MONTHS_RU[now.getMonth()]}, ${DAYS_RU[now.getDay()]}`;
  els.forEach(el => { el.textContent = text; });
}

function normalizeHeaderKey(headerText) { return String(headerText || '').trim().replace(/\s+/g, ' '); }

function formatClientStamp() {
  const now = new Date(), pad = n => String(n).padStart(2, '0');
  return `${pad(now.getDate())}.${pad(now.getMonth() + 1)}.${now.getFullYear()} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

function renderLastUpdated(stamp) {
  const dateEl = document.getElementById('lastUpdatedDate'), noteEl = document.getElementById('lastUpdatedNote');
  if (dateEl) dateEl.textContent = '';
  if (noteEl) noteEl.textContent = stamp ? 'Друзья, проверьте свои пункты. Изменённые ячейки выделены зелёным цветом.' : '';
}

function getActiveVpsTableId() {
  return activeVpsTab === 'week' ? 'table3' : 'table2';
}

function getActiveVpsTableIndex() {
  return activeVpsTab === 'week' ? 3 : 2;
}

function applyTableOffset(table, offset) {
  const cells = table.querySelectorAll('th:not(:first-child), td:not(:first-child)');
  for (let i = 0; i < cells.length; i++) {
    cells[i].style.transform = `translate3d(-${offset}px, 0, 0)`;
  }
}

function animateTableToOffset(tableId, targetOffset, duration) {
  const table = document.getElementById(tableId);
  if (!table) return;
  if (sliderAnimState[tableId] && sliderAnimState[tableId].rafId) {
    cancelAnimationFrame(sliderAnimState[tableId].rafId);
  }
  const startOffset = (sliderAnimState[tableId] && typeof sliderAnimState[tableId].current === 'number')
    ? sliderAnimState[tableId].current
    : targetOffset;

  if (duration <= 0 || Math.abs(targetOffset - startOffset) < 0.5) {
    sliderAnimState[tableId] = { current: targetOffset, rafId: null };
    applyTableOffset(table, targetOffset);
    return;
  }

  const startTime = performance.now();
  const step = now => {
    const t = Math.min(1, (now - startTime) / duration);
    const ease = 1 - Math.pow(1 - t, 3);
    const current = startOffset + (targetOffset - startOffset) * ease;
    sliderAnimState[tableId].current = current;
    applyTableOffset(table, current);
    if (t < 1) {
      sliderAnimState[tableId].rafId = requestAnimationFrame(step);
    } else {
      sliderAnimState[tableId].rafId = null;
    }
  };
  sliderAnimState[tableId] = { current: startOffset, rafId: requestAnimationFrame(step) };
}

function setTableColumnIndex(tableId, targetIdx, instant) {
  const table = document.getElementById(tableId);
  const state = colSliderState[tableId];
  if (!table || !state) return;
  const headers = table.querySelectorAll('tr:first-child th');
  if (headers.length < 2) {
    state.idx = 0;
    state.max = 0;
    if (tableId === getActiveVpsTableId()) updateVpsNavUI();
    return;
  }
  const maxIdx = headers.length - 2;
  state.max = maxIdx;
  const clamped = Math.max(0, Math.min(maxIdx, targetIdx));
  state.idx = clamped;
  const stickyWidth = headers[0].offsetWidth;
  const targetHeader = headers[clamped + 1];
  const offset = targetHeader ? Math.max(0, targetHeader.offsetLeft - stickyWidth) : 0;

  animateTableToOffset(tableId, offset, instant ? 0 : 420);
  if (tableId === getActiveVpsTableId()) updateVpsNavUI();
}
function resetToCurrentWeeks(instant) {
  if (mainActiveCol > 0) setTableColumnIndex('table1', mainActiveCol - 1, instant);
  if (!isVpsArchiveMode) {
    if (vpsWeekActiveCol > 0) setTableColumnIndex('table3', vpsWeekActiveCol - 1, instant);
    if (vpsSunActiveCol > 0) setTableColumnIndex('table2', vpsSunActiveCol - 1, instant);
  }
}

function updateVpsNavUI() {
  const state = colSliderState[getActiveVpsTableId()];
  const prevBtn = document.getElementById('vpsPrevWeekBtn');
  const nextBtn = document.getElementById('vpsNextWeekBtn');
  if (!state || !prevBtn || !nextBtn) return;

  prevBtn.disabled = state.idx <= 0;
  nextBtn.disabled = state.idx >= state.max;
}

function stepVpsWeek(delta) {
  if (isVpsArchiveMode) return;
  const tableId = getActiveVpsTableId();
  const state = colSliderState[tableId];
  if (!state) return;
  setTableColumnIndex(tableId, state.idx + delta, false);
}

function renderVpsArchiveList() {
  const listEl = document.getElementById('vpsArchiveList');
  if (!listEl) return;
  const prevScrollTop = listEl.scrollTop;
  listEl.innerHTML = '';

  const isWeekTab = activeVpsTab === 'week';
  const archiveKey = isWeekTab ? 'archive3' : 'archive2';
  const rows = (cachedData && cachedData[archiveKey]) ? cachedData[archiveKey] : [];

  if (!rows.length || !rows[0] || rows[0].length <= 1) {
    const empty = document.createElement('div');
    empty.className = 'vps-archive-empty';
    empty.textContent = 'Прошедших недель пока нет.';
    listEl.appendChild(empty);
    return;
  }

  const headerRow = rows[0] || [];
  let whoRowIdx = rows.findIndex((r, i) => i > 0 && /кто/i.test(String(r[0] || '')));
  if (whoRowIdx === -1 && rows.length > 1) whoRowIdx = 1;
  let topicRowIdx = rows.findIndex((r, i) => i > 0 && /тема/i.test(String(r[0] || '')));
  if (topicRowIdx === -1 && rows.length > 2) topicRowIdx = 2;
  const descRowIdx = 3;

  for (let c = 1; c < headerRow.length; c++) {
    const rawDate = String(headerRow[c] || '').trim();
    const rawWho = whoRowIdx !== -1 ? String((rows[whoRowIdx] || [])[c] || '').trim() : '';
    const rawTopic = topicRowIdx !== -1 ? String((rows[topicRowIdx] || [])[c] || '').trim() : '';
    const rawDesc = descRowIdx !== -1 ? String((rows[descRowIdx] || [])[c] || '').trim() : '';

    if (!rawDate && !rawWho && !rawTopic && !rawDesc) continue;

    const card = document.createElement('div');
    card.className = 'vps-archive-card';
    const isExpanded = Boolean(expandedArchiveCards[archiveKey][c]);
    if (isExpanded) card.classList.add('expanded');

    card.addEventListener('click', () => {
      const nextState = !card.classList.contains('expanded');
      expandedArchiveCards[archiveKey][c] = nextState;
      card.classList.toggle('expanded', nextState);
    });

    const header = document.createElement('div');
    header.className = 'vps-archive-card-header';

    const dateSpan = document.createElement('span');
    dateSpan.className = 'vps-archive-date';
    dateSpan.textContent = rawDate.replace(/\n/g, ' ').replace(/\s*воскресенье/i, ' (воскресенье)') || 'Без даты';
    header.appendChild(dateSpan);

    if (rawWho && !isWeekTab) {
      const whoSpan = document.createElement('span');
      whoSpan.className = 'vps-archive-who';
      whoSpan.textContent = rawWho;
      header.appendChild(whoSpan);
    }

    card.appendChild(header);

    const topicRow = document.createElement('div');
    topicRow.className = 'vps-archive-topic-row';

    const topicDiv = document.createElement('div');
    topicDiv.className = 'vps-archive-topic';
    if (rawTopic) {
      topicDiv.textContent = rawTopic;
    } else {
      topicDiv.classList.add('empty');
      topicDiv.textContent = 'Тема не указана';
    }
    topicRow.appendChild(topicDiv);

    const chev = document.createElement('span');
    chev.className = 'vps-archive-chevron';
    chev.textContent = '▾';
    topicRow.appendChild(chev);

    card.appendChild(topicRow);

    const detailsDiv = document.createElement('div');
    detailsDiv.className = 'vps-archive-details';
    if (rawDesc) {
      detailsDiv.textContent = rawDesc;
    } else {
      const emptyDetails = document.createElement('span');
      emptyDetails.className = 'vps-archive-details-empty';
      emptyDetails.textContent = 'Подробное описание отсутствует';
      detailsDiv.appendChild(emptyDetails);
    }
    card.appendChild(detailsDiv);

    listEl.appendChild(card);
  }

  listEl.scrollTop = prevScrollTop;
}
function updateVpsTabsUI() {
  const weekBtn = document.getElementById('vpsTabWeekBtn');
  const sunBtn = document.getElementById('vpsTabSunBtn');
  if (weekBtn) {
    const isWeek = activeVpsTab === 'week';
    weekBtn.classList.toggle('active', isWeek);
    weekBtn.setAttribute('aria-selected', isWeek ? 'true' : 'false');
  }
  if (sunBtn) {
    const isSun = activeVpsTab === 'sunday';
    sunBtn.classList.toggle('active', isSun);
    sunBtn.setAttribute('aria-selected', isSun ? 'true' : 'false');
  }
}

function switchVpsTab(tab) {
  if (tab !== 'week' && tab !== 'sunday') return;
  if (activeVpsTab === tab) return;
  const activeEl = document.activeElement;
  if (activeEl && activeEl.isContentEditable) {
    activeEl.dispatchEvent(new Event('blur'));
    activeEl.blur();
  } else if (activeEl && typeof activeEl.blur === 'function') {
    activeEl.blur();
  }
  isEditEnabled2 = false;
  isEditEnabled3 = false;
  activeVpsTab = tab;
  updateVpsTabsUI();
  updateEditToggleUI();
  syncVpsViewContainers();
  if (isVpsArchiveMode) {
    const listEl = document.getElementById('vpsArchiveList');
    if (listEl) listEl.scrollTop = listEl.scrollHeight;
  } else {
    requestAnimationFrame(() => {
      const tableId = getActiveVpsTableId();
      const activeCol = activeVpsTab === 'week' ? vpsWeekActiveCol : vpsSunActiveCol;
      if (activeCol > 0) {
        setTableColumnIndex(tableId, activeCol - 1, true);
      } else {
        setTableColumnIndex(tableId, colSliderState[tableId].idx, true);
      }
    });
  }
}

function syncVpsViewContainers() {
  const scroll2 = document.getElementById('scroll2');
  const scroll3 = document.getElementById('scroll3');
  const archiveList = document.getElementById('vpsArchiveList');
  const navBar = document.getElementById('vpsNavBar');

  if (isVpsArchiveMode) {
    if (scroll2) scroll2.style.display = 'none';
    if (scroll3) scroll3.style.display = 'none';
    if (navBar) navBar.style.display = 'none';
    if (archiveList) {
      archiveList.style.display = 'flex';
      renderVpsArchiveList();
    }
  } else {
    if (archiveList) archiveList.style.display = 'none';
    if (scroll3) scroll3.style.display = activeVpsTab === 'week' ? 'block' : 'none';
    if (scroll2) scroll2.style.display = activeVpsTab === 'sunday' ? 'block' : 'none';
    if (navBar) navBar.style.display = 'flex';
    updateVpsNavUI();
  }
}

function applyVpsArchiveState(enabled) {
  const activeEl = document.activeElement;
  if (activeEl && activeEl.isContentEditable) {
    activeEl.dispatchEvent(new Event('blur'));
    activeEl.blur();
  }
  isVpsArchiveMode = enabled;
  isEditEnabled2 = false;
  isEditEnabled3 = false;
  updateEditToggleUI();
  syncVpsViewContainers();
  if (isVpsArchiveMode) {
    const listEl = document.getElementById('vpsArchiveList');
    if (listEl) listEl.scrollTop = listEl.scrollHeight;
  } else if (cachedData) {
    if (activeVpsTab === 'week') {
      vpsWeekActiveCol = renderTable('table3', cachedData.table3 || [], 3);
      setTableColumnIndex('table3', vpsWeekActiveCol > 0 ? vpsWeekActiveCol - 1 : 0, true);
    } else {
      vpsSunActiveCol = renderTable('table2', cachedData.table2 || [], 2);
      setTableColumnIndex('table2', vpsSunActiveCol > 0 ? vpsSunActiveCol - 1 : 0, true);
    }
  }
}

function openSecretModal() {
  const modal = document.getElementById('secretModal');
  const input = document.getElementById('secretCodeInput');
  if (modal && input) {
    input.value = '';
    input.placeholder = '****';
    modal.style.display = 'flex';
    setTimeout(() => input.focus(), 50);
  }
}

function toggleVpsArchive() {
  applyVpsArchiveState(!isVpsArchiveMode);
}
function updateEditToggleUI() {
  const hidden = Boolean(OFFLINE_SNAPSHOT || isForceReadOnly);
  const active1 = !isViewOnlyMode && isEditEnabled1;
  const activeVps = !isViewOnlyMode && (activeVpsTab === 'week' ? isEditEnabled3 : isEditEnabled2);

  const vpsBar = document.getElementById('vpsEditBar');
  if (vpsBar) {
    vpsBar.style.display = 'flex';
    vpsBar.classList.toggle('archive-active', isVpsArchiveMode);
  }

  const archBtn = document.getElementById('vpsArchiveToggleBtn');
  const archGroup = document.getElementById('vpsArchiveControlGroup');
  if (archBtn && archGroup) {
    archBtn.setAttribute('aria-checked', isVpsArchiveMode ? 'true' : 'false');
    archBtn.classList.toggle('active', isVpsArchiveMode);
    archGroup.classList.toggle('active', isVpsArchiveMode);
  }

  const items = [
    { btn: document.getElementById('editToggleBtn'), group: document.getElementById('editControlGroup'), active: active1, hideItem: hidden },
    { btn: document.getElementById('vpsEditToggleBtn'), group: document.getElementById('vpsEditControlGroup'), active: activeVps, hideItem: hidden || isVpsArchiveMode }
  ];

  items.forEach(({ btn, group, active, hideItem }) => {
    if (!btn) return;
    if (hideItem) {
      if (group) group.style.display = 'none';
      else btn.style.display = 'none';
      return;
    }
    if (group) group.style.display = 'inline-flex';
    btn.style.display = 'inline-flex';
    btn.setAttribute('aria-checked', active ? 'true' : 'false');
    btn.classList.toggle('active', active);
    if (group) group.classList.toggle('active', active);
  });
}

function applyEditModeState(tableIndex, enabled) {
  if (tableIndex === 1) isEditEnabled1 = enabled;
  else if (tableIndex === 2) isEditEnabled2 = enabled;
  else if (tableIndex === 3) isEditEnabled3 = enabled;
  updateEditToggleUI();
  if (cachedData) {
    if (tableIndex === 1) {
      const idx1 = colSliderState.table1.idx;
      mainActiveCol = renderTable('table1', cachedData.table1, 1);
      setTableColumnIndex('table1', idx1, true);
    } else if (tableIndex === 2 && !isVpsArchiveMode) {
      const idx2 = colSliderState.table2.idx;
      vpsSunActiveCol = renderTable('table2', cachedData.table2 || [], 2);
      setTableColumnIndex('table2', idx2, true);
    } else if (tableIndex === 3 && !isVpsArchiveMode) {
      const idx3 = colSliderState.table3.idx;
      vpsWeekActiveCol = renderTable('table3', cachedData.table3 || [], 3);
      setTableColumnIndex('table3', idx3, true);
    }
  }
}

function turnOffAllEditModes() {
  const activeEl = document.activeElement;
  if (activeEl && activeEl.isContentEditable) {
    activeEl.dispatchEvent(new Event('blur'));
    activeEl.blur();
  } else if (activeEl && typeof activeEl.blur === 'function') {
    activeEl.blur();
  }

  const had1 = isEditEnabled1;
  const had2 = isEditEnabled2;
  const had3 = isEditEnabled3;
  isEditEnabled1 = false;
  isEditEnabled2 = false;
  isEditEnabled3 = false;
  updateEditToggleUI();
  if (cachedData) {
    if (had1) {
      const idx1 = colSliderState.table1.idx;
      mainActiveCol = renderTable('table1', cachedData.table1, 1);
      setTableColumnIndex('table1', idx1, true);
    }
    if (had2 && !isVpsArchiveMode) {
      const idx2 = colSliderState.table2.idx;
      vpsSunActiveCol = renderTable('table2', cachedData.table2 || [], 2);
      setTableColumnIndex('table2', idx2, true);
    }
    if (had3 && !isVpsArchiveMode) {
      const idx3 = colSliderState.table3.idx;
      vpsWeekActiveCol = renderTable('table3', cachedData.table3 || [], 3);
      setTableColumnIndex('table3', idx3, true);
    }
  }
}
function toggleEditMode(tableIndex) {
  if (OFFLINE_SNAPSHOT || isForceReadOnly) return;
  if (tableIndex !== 1 && isVpsArchiveMode) return;
  const targetIdx = tableIndex === 1 ? 1 : getActiveVpsTableIndex();
  if (isViewOnlyMode) {
    pendingSecretAction = { type: 'edit', table: targetIdx };
    openSecretModal();
    return;
  }
  const currentVal = targetIdx === 1 ? isEditEnabled1 : (targetIdx === 3 ? isEditEnabled3 : isEditEnabled2);
  applyEditModeState(targetIdx, !currentVal);
}

function closeSecretModal() {
  pendingSecretAction = null;
  const modal = document.getElementById('secretModal');
  if (modal) modal.style.display = 'none';
}

function submitSecretCode() {
  const input = document.getElementById('secretCodeInput');
  const code = input ? String(input.value || '').trim() : '';
  if (code === EXPECTED_SECRET) {
    const action = pendingSecretAction || { type: 'edit', table: 1 };
    editorSecret = code;
    try { localStorage.setItem(EDITOR_KEY_STORAGE, editorSecret); } catch (e) {}
    isViewOnlyMode = false;
    closeSecretModal();
    applyEditModeState(action.table || 1, true);
  } else if (input) {
    input.value = '';
    input.placeholder = 'Неверный код';
    input.focus();
  }
}

function openVpsSheet() {
  renderTodayDate();
  const sheet = document.getElementById('vpsSheet');
  if (!sheet || sheet.classList.contains('open')) return;
  activeVpsTab = 'sunday';
  isEditEnabled2 = false;
  isEditEnabled3 = false;
  sheet.style.transform = '';

  sheet.classList.add('open');
  try { history.pushState({ vpsOpen: true }, ''); } catch (e) {}
  updateVpsTabsUI();
  updateEditToggleUI();
  syncVpsViewContainers();
  requestAnimationFrame(() => {
    if (!isVpsArchiveMode) {
      const tableId = getActiveVpsTableId();
      const activeCol = activeVpsTab === 'week' ? vpsWeekActiveCol : vpsSunActiveCol;
      if (activeCol > 0) {
        setTableColumnIndex(tableId, activeCol - 1, true);
      } else {
        updateVpsNavUI();
      }
    }
  });
}

function closeVpsSheet(fromPopState) {
  const sheet = document.getElementById('vpsSheet');
  if (!sheet || !sheet.classList.contains('open')) return;
  sheet.style.transform = '';
  sheet.classList.remove('open');
  if (isVpsArchiveMode) {
    isVpsArchiveMode = false;
    updateEditToggleUI();
    syncVpsViewContainers();
    if (cachedData) {
      vpsWeekActiveCol = renderTable('table3', cachedData.table3 || [], 3);
      vpsSunActiveCol = renderTable('table2', cachedData.table2 || [], 2);
    }
  }
  turnOffAllEditModes();
  resetToCurrentWeeks(true);
  if (!fromPopState && history.state && history.state.vpsOpen) {
    try { history.back(); } catch (e) {}
  }
}

function initVpsSwipeAndBack() {
  const sheet = document.getElementById('vpsSheet');
  if (!sheet) return;
  window.addEventListener('popstate', () => {
    if (sheet.classList.contains('open')) {
      closeVpsSheet(true);
    }
  });
}

function getCurrentWeekLabel(tableIndex) {
  const now = new Date(), day = now.getDay(), diffToMonday = day === 0 ? -6 : 1 - day;
  const monDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + diffToMonday);
  if (tableIndex === 3) {
    const sunDate = new Date(monDate.getFullYear(), monDate.getMonth(), monDate.getDate() + 6);
    const pad = n => String(n).padStart(2, '0');
    return `с ${pad(monDate.getDate())} по ${pad(sunDate.getDate())} ${MONTHS_RU.at(sunDate.getMonth())}`;
  }
  const targetDate = new Date(monDate.getFullYear(), monDate.getMonth(), monDate.getDate());
  if (tableIndex === 2) targetDate.setDate(targetDate.getDate() + 6);
  return `${targetDate.getDate()} ${MONTHS_RU.at(targetDate.getMonth())}`;
}

function formatMondayToSundaySubHeader(mondayText) {
  const clean = String(mondayText || '').trim().toLowerCase();
  const m = clean.match(/^(\d{1,2})\s+([а-яё]+)/);
  if (!m) return String(mondayText || '').replace(/\s*воскресенье/gi, '').trim();
  const day = parseInt(m[1], 10);
  const monthIdx = MONTHS_RU.indexOf(m[2]);
  if (monthIdx === -1) return String(mondayText || '').replace(/\s*воскресенье/gi, '').trim();
  const now = new Date();
  let year = now.getFullYear();
  if (now.getMonth() >= 10 && monthIdx <= 1) year += 1;
  else if (now.getMonth() <= 1 && monthIdx >= 10) year -= 1;
  const sunDate = new Date(year, monthIdx, day + 6);
  return `${sunDate.getDate()} ${MONTHS_RU[sunDate.getMonth()]}`;
}
function renderTable(tableId, rows, tableIndex) {
  const table = document.getElementById(tableId);
  if (!table) return -1;
  table.innerHTML = '';
  if ((!rows || !rows.length) && tableIndex !== 2 && tableIndex !== 3) return -1;

  let normalizedRows = Array.isArray(rows) ? rows.map(r => (Array.isArray(r) ? r.slice() : [])) : [];
  if (tableIndex === 2 || tableIndex === 3) {
    if (!normalizedRows[0]) normalizedRows[0] = ['Дата'];
    let hasAnyDate = false;
    for (let c = 1; c < normalizedRows[0].length; c++) {
      if (String(normalizedRows[0][c] || '').trim() !== '') {
        hasAnyDate = true;
        break;
      }
    }
    if (!hasAnyDate) {
      const now = new Date(), day = now.getDay(), diffToMon = day === 0 ? -6 : 1 - day;
      const baseMon = new Date(now.getFullYear(), now.getMonth(), now.getDate() + diffToMon);
      const pad = n => String(n).padStart(2, '0');
      normalizedRows[0] = ['Дата'];
      for (let i = 0; i < 52; i++) {
        if (tableIndex === 3) {
          const m = new Date(baseMon.getFullYear(), baseMon.getMonth(), baseMon.getDate() + i * 7);
          const s = new Date(m.getFullYear(), m.getMonth(), m.getDate() + 6);
          normalizedRows[0].push(`По группам\nс ${pad(m.getDate())} по ${pad(s.getDate())} ${MONTHS_RU[s.getMonth()]}`);
        } else {
          const s = new Date(baseMon.getFullYear(), baseMon.getMonth(), baseMon.getDate() + 6 + i * 7);
          normalizedRows[0].push(`${s.getDate()} ${MONTHS_RU[s.getMonth()]}\nвоскресенье`);
        }
      }
    }
    const header = normalizedRows[0];
    let lastValidCol = 0;
    for (let c = 1; c < header.length; c++) {
      if (String(header[c] || '').trim() !== '') {
        lastValidCol = c;
      }
    }
    const colCount = Math.max(lastValidCol + 1, 2);
    const defaultLabels = ['Дата', 'Кто', 'Тема', ''];
    while (normalizedRows.length < 4) {
      const newRow = new Array(colCount).fill('');
      newRow[0] = defaultLabels[normalizedRows.length] || '';
      normalizedRows.push(newRow);
    }
    normalizedRows = normalizedRows.slice(0, 4);
    normalizedRows[0][0] = 'Дата';
    normalizedRows[1][0] = 'Кто';
    normalizedRows[2][0] = 'Тема';
    normalizedRows[3][0] = '';
    for (let r = 0; r < 4; r++) {
      normalizedRows[r] = normalizedRows[r].slice(0, colCount);
      while (normalizedRows[r].length < colCount) {
        normalizedRows[r].push('');
      }
    }
  }
  rows = normalizedRows;
  const currentWeekLabel = getCurrentWeekLabel(tableIndex);
  let activeCol = -1;
  const recentEdits = (cachedData && cachedData.recentEdits) ? cachedData.recentEdits : {};
  const isVpsTable = (tableIndex === 2 || tableIndex === 3);
  const tableEditFlag = tableIndex === 1
    ? isEditEnabled1
    : ((tableIndex === 3 ? isEditEnabled3 : isEditEnabled2) && !isVpsArchiveMode);
  const canEdit = !isViewOnlyMode && !isForceReadOnly && !OFFLINE_SNAPSHOT && tableEditFlag;
  const headerRow = rows.at(0) || [], nowMs = Date.now(), mappedRows = rows.map((row, idx) => ({ row, origIdx: idx }));

  const swapRaspAndZakl = (startIdx, endIdx) => {
    let raspIdx = -1;
    let zaklIdx = -1;
    for (let i = startIdx; i < endIdx; i++) {
      const label = String(mappedRows[i].row.at(0) || '').replace(/\s+/g, ' ').trim().toLowerCase();
      if (raspIdx === -1 && label.includes('расп')) raspIdx = i;
      if (zaklIdx === -1 && label.includes('закл')) zaklIdx = i;
    }
    if (raspIdx !== -1 && zaklIdx !== -1 && raspIdx < zaklIdx) {
      const temp = mappedRows[raspIdx];
      mappedRows[raspIdx] = mappedRows[zaklIdx];
      mappedRows[zaklIdx] = temp;
    }
  };

  if (tableIndex === 1) {
    const splitIdx = mappedRows.findIndex(item => item.origIdx === 15);
    if (splitIdx !== -1) {
      swapRaspAndZakl(1, splitIdx);
      swapRaspAndZakl(splitIdx + 1, mappedRows.length);
    } else {
      swapRaspAndZakl(1, mappedRows.length);
    }
  } else {
    swapRaspAndZakl(1, mappedRows.length);
  }

  mappedRows.forEach(({ row, origIdx }, visualIdx) => {
    if (tableIndex === 3 && origIdx === 1) return;
    const tr = document.createElement('tr');
    const isSpacer = (tableIndex === 1 && origIdx === 15), isSubHeader = (tableIndex === 1 && origIdx === 16);
    const rowLabel = String(row.at(0) || '').trim();

    const isLongBodyRow = (isVpsTable && origIdx === 3);
    if (isSpacer) tr.classList.add('spacer-row');
    if (isSubHeader) tr.classList.add('sub-header-row');
    const isTask3to7 = /^(?:№\s*)?[3-7](?:\D|$)/.test(rowLabel) || (origIdx >= 4 && origIdx <= 8);
    if (tableIndex === 1 && origIdx > 0 && origIdx < 15 && isTask3to7) tr.classList.add('beige-row');

    row.forEach((cellVal, cIdx) => {
      const cell = document.createElement(visualIdx === 0 ? 'th' : 'td');
      let formattedVal = cellVal;
      if (visualIdx === 0 && cIdx > 0) {
        formattedVal = String(cellVal).replace(/\s*воскресенье/i, '\nвоскресенье');
      } else if (isSubHeader && cIdx > 0) {
        formattedVal = formatMondayToSundaySubHeader(cellVal);
      } else if (isSubHeader && cIdx === 0) {
        formattedVal = 'Воскресенье';
      }
      if (isVpsTable && visualIdx === 0 && cIdx === 0) formattedVal = 'ВПС';
      if (visualIdx === 0 && cIdx > 0 && String(cellVal).includes(currentWeekLabel)) activeCol = cIdx;
      if (tableIndex === 1 && visualIdx > 0 && cIdx > 0 && !isSpacer && !isSubHeader) {
        const hKey = normalizeHeaderKey(headerRow.at(cIdx)), exp = recentEdits[`${tableIndex}_${origIdx}_${hKey}`];
        if (exp && exp > nowMs) cell.classList.add('edited-cell');
      }
      if (isLongBodyRow && cIdx > 0) {
        cell.classList.add('tema-cell');
      }
      cell.textContent = isSpacer ? '' : formattedVal;
      if (canEdit && origIdx > 0 && !isSpacer && !isSubHeader) {
        cell.contentEditable = 'true';
        let cellTimer = null;
        let currentSavedVal = String(cellVal);
        const initiallyEmpty = currentSavedVal.trim() === '';
        const commitCell = () => {
          clearTimeout(cellTimer);
          const newVal = cell.innerText.replace(/\r\n/g, '\n').replace(/\n$/, '');
          if (newVal !== currentSavedVal) {
            currentSavedVal = newVal;
            saveCell(tableIndex, origIdx, cIdx, newVal, cell, false, initiallyEmpty);
          }
        };
        cell.addEventListener('input', () => {
          clearTimeout(cellTimer);
          cellTimer = setTimeout(commitCell, 800);
        });
        cell.addEventListener('blur', commitCell);
      }
      tr.appendChild(cell);
    });
    table.appendChild(tr);
  });
  return activeCol;
}
function initColumnSnap(scrollId, tableId) {
  const container = document.getElementById(scrollId);
  const table = document.getElementById(tableId);
  if (!container || !table) return;

  let startX = 0, startY = 0, lockedAxis = '', baseOffset = 0, isDragging = false;
  let lastX = 0, lastTime = 0, velocity = 0;

  const isThisTableEditing = () => {
    if (tableId === 'table1') return isEditEnabled1;
    if (tableId === 'table3') return isEditEnabled3;
    return isEditEnabled2;
  };

  container.addEventListener('touchstart', e => {
    if (isThisTableEditing() && document.activeElement && container.contains(document.activeElement)) return;
    if (!e.touches.length) return;
    if (sliderAnimState[tableId] && sliderAnimState[tableId].rafId) {
      cancelAnimationFrame(sliderAnimState[tableId].rafId);
      sliderAnimState[tableId].rafId = null;
    }
    startX = lastX = e.touches[0].clientX;
    startY = e.touches[0].clientY;
    lastTime = performance.now();
    velocity = 0;
    lockedAxis = '';
    isDragging = false;

    if (sliderAnimState[tableId] && typeof sliderAnimState[tableId].current === 'number') {
      baseOffset = sliderAnimState[tableId].current;
    } else {
      const headers = table.querySelectorAll('tr:first-child th');
      const state = colSliderState[tableId];
      if (headers.length >= 2 && state) {
        const stickyWidth = headers[0].offsetWidth;
        const targetHeader = headers[state.idx + 1];
        baseOffset = targetHeader ? Math.max(0, targetHeader.offsetLeft - stickyWidth) : 0;
      } else {
        baseOffset = 0;
      }
    }
  }, { passive: true });

  container.addEventListener('touchmove', e => {
    if (!e.touches.length) return;
    const curX = e.touches[0].clientX;
    const curY = e.touches[0].clientY;
    const rawDx = curX - startX;
    const rawDy = curY - startY;

    if (!lockedAxis && (Math.abs(rawDx) > 6 || Math.abs(rawDy) > 6)) {
      lockedAxis = Math.abs(rawDx) > Math.abs(rawDy) ? 'x' : 'y';
    }
    if (lockedAxis !== 'x') return;
    if (isThisTableEditing() && document.activeElement && container.contains(document.activeElement)) return;

    const now = performance.now();
    const dt = now - lastTime;
    if (dt > 0) {
      velocity = (curX - lastX) / dt;
    }
    lastX = curX;
    lastTime = now;

    isDragging = true;
    const headers = table.querySelectorAll('tr:first-child th');
    const state = colSliderState[tableId];
    let maxOffset = 0;
    if (headers.length >= 2 && state) {
      const stickyWidth = headers[0].offsetWidth;
      const lastHeader = headers[state.max + 1];
      maxOffset = lastHeader ? Math.max(0, lastHeader.offsetLeft - stickyWidth) : 0;
    }
    let nextOffset = baseOffset - rawDx;
    if (nextOffset < 0) nextOffset = nextOffset * 0.25;
    else if (nextOffset > maxOffset) nextOffset = maxOffset + (nextOffset - maxOffset) * 0.25;

    sliderAnimState[tableId] = { current: nextOffset, rafId: null };
    applyTableOffset(table, nextOffset);
  }, { passive: true });

  container.addEventListener('touchend', () => {
    if (isThisTableEditing() && document.activeElement && container.contains(document.activeElement)) return;
    if (lockedAxis !== 'x' && !isDragging) return;
    isDragging = false;

    const headers = table.querySelectorAll('tr:first-child th');
    const state = colSliderState[tableId];
    if (headers.length < 2 || !state) return;

    const stickyWidth = headers[0].offsetWidth;
    const currentOffset = (sliderAnimState[tableId] && typeof sliderAnimState[tableId].current === 'number')
      ? sliderAnimState[tableId].current
      : baseOffset;

    const projectedOffset = currentOffset - velocity * 180;
    let bestIdx = 0;
    let minDiff = Infinity;
    for (let i = 1; i < headers.length; i++) {
      const colOffset = Math.max(0, headers[i].offsetLeft - stickyWidth);
      const diff = Math.abs(colOffset - projectedOffset);
      if (diff < minDiff) {
        minDiff = diff;
        bestIdx = i - 1;
      }
    }
    setTableColumnIndex(tableId, bestIdx, false);
  }, { passive: true });

  window.addEventListener('resize', () => {
    requestAnimationFrame(() => {
      const state = colSliderState[tableId];
      if (state) setTableColumnIndex(tableId, state.idx, true);
    });
  }, { passive: true });
}

function saveCell(tableIndex, rowIndex, colIndex, value, cellElement, isArchive, wasEmpty) {
  const tableEditFlag = tableIndex === 1
    ? isEditEnabled1
    : (tableIndex === 3 ? isEditEnabled3 : isEditEnabled2);
  if (isViewOnlyMode || isForceReadOnly || OFFLINE_SNAPSHOT || !tableEditFlag) return;
  const status = document.getElementById('syncStatus');
  status.textContent = 'Сохранение...';
  const localStamp = formatClientStamp();
  const isNowEmpty = String(value || '').trim() === '';

  if (cellElement && tableIndex === 1 && !isArchive) {
    if (wasEmpty || isNowEmpty) {
      cellElement.classList.remove('edited-cell');
    } else {
      cellElement.classList.add('edited-cell');
    }
  }
  if (cachedData) {
    let targetTable;
    if (isArchive) {
      targetTable = tableIndex === 3 ? cachedData.archive3 : cachedData.archive2;
    } else {
      targetTable = tableIndex === 1 ? cachedData.table1 : (tableIndex === 3 ? cachedData.table3 : cachedData.table2);
    }
    if (targetTable) {
      while (targetTable.length <= rowIndex) {
        targetTable.push([]);
      }
      targetTable[rowIndex][colIndex] = value;
      cachedData.lastUpdated = localStamp;
      if (!isArchive) {
        const hKey = normalizeHeaderKey((targetTable.at(0) || []).at(colIndex));
        if (!cachedData.recentEdits) cachedData.recentEdits = {};
        if (!wasEmpty && !isNowEmpty) {
          cachedData.recentEdits[`${tableIndex}_${rowIndex}_${hKey}`] = Date.now() + 14 * 24 * 60 * 60 * 1000;
        } else {
          delete cachedData.recentEdits[`${tableIndex}_${rowIndex}_${hKey}`];
        }
      }
      renderLastUpdated(localStamp);
      try { localStorage.setItem(CACHE_KEY, JSON.stringify(cachedData)); } catch (e) {}
    }
  }
  const onSaved = res => {
    const finalStamp = (res && res.stamp) ? res.stamp : localStamp;
    renderLastUpdated(finalStamp);
    if (cachedData) {
      cachedData.lastUpdated = finalStamp;
      if (res && res.recentEdits) cachedData.recentEdits = res.recentEdits;
      try { localStorage.setItem(CACHE_KEY, JSON.stringify(cachedData)); } catch (e) {}
    }
    status.style.color = '#1a73e8';
    status.textContent = 'Сохранено';
    setTimeout(() => {
      if (status.textContent === 'Сохранено') {
        if (navigator.onLine) {
          status.style.color = '#1a73e8';
          status.textContent = 'В сети';
        } else {
          status.style.color = '#d93025';
          status.textContent = 'Нет сети\nГрафик не обновляется';
        }
      }
    }, 1500);
  };
  const onError = () => {
    status.style.color = '#d93025';
    status.textContent = 'Нет сети\nГрафик не обновляется';
  };

  fetch(API_URL, {
    method: 'POST',
    mode: 'no-cors',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({
      action: 'updateCell',
      secret: editorSecret,
      tableIndex: tableIndex,
      rowIndex: rowIndex,
      colIndex: colIndex,
      value: value,
      isArchive: Boolean(isArchive),
      wasEmpty: Boolean(wasEmpty)
    })
  }).then(() => onSaved(null)).catch(onError);
}
function applyData(data, preserveScroll) {
  const prevIdx1 = colSliderState.table1.idx;
  const prevIdx2 = colSliderState.table2.idx;
  const prevIdx3 = colSliderState.table3.idx;
  cachedData = data;
  renderLastUpdated(data.lastUpdated || '');
  mainActiveCol = renderTable('table1', data.table1, 1);
  vpsWeekActiveCol = renderTable('table3', data.table3 || [], 3);
  vpsSunActiveCol = renderTable('table2', data.table2 || [], 2);
  syncVpsViewContainers();
  requestAnimationFrame(() => {
    if (preserveScroll) {
      setTableColumnIndex('table1', prevIdx1, true);
      if (!isVpsArchiveMode) {
        setTableColumnIndex('table3', prevIdx3, true);
        setTableColumnIndex('table2', prevIdx2, true);
      }
    } else {
      if (mainActiveCol > 0) setTableColumnIndex('table1', mainActiveCol - 1, true);
      if (!isVpsArchiveMode) {
        if (vpsWeekActiveCol > 0) setTableColumnIndex('table3', vpsWeekActiveCol - 1, true);
        if (vpsSunActiveCol > 0) setTableColumnIndex('table2', vpsSunActiveCol - 1, true);
      }
    }
  });
  const dlBtn = document.getElementById('downloadOfflineBtn');
  if (dlBtn) { if (OFFLINE_SNAPSHOT || isApkApp) dlBtn.style.display = 'none'; else dlBtn.style.display = 'inline-block'; }
}

function openDownloadModal() { if (cachedData) document.getElementById('confirmModal').style.display = 'flex'; }
function closeDownloadModal() { document.getElementById('confirmModal').style.display = 'none'; }
function confirmAndDownload() { closeDownloadModal(); downloadOfflineFile(); }

function downloadOfflineFile() {
  if (!cachedData) return;
  const now = new Date(), pad = n => String(n).padStart(2, '0');
  const stamp = `${pad(now.getDate())}.${pad(now.getMonth() + 1)}.${now.getFullYear()} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
  const snapshotPayload = JSON.stringify({ savedAt: stamp, data: cachedData }).replace(/<\/script>/gi, '<\\/script>');
  const cloneDoc = document.documentElement.cloneNode(true);
  const cloneHint = cloneDoc.querySelector('#viewerHint'); if (cloneHint) cloneHint.style.display = 'block';
  const cloneEditBtn = cloneDoc.querySelector('#editToggleBtn'); if (cloneEditBtn) cloneEditBtn.style.display = 'none';
  const cloneVpsEditBtn = cloneDoc.querySelector('#vpsEditToggleBtn'); if (cloneVpsEditBtn) cloneVpsEditBtn.style.display = 'none';
  const cloneModal = cloneDoc.querySelector('#confirmModal'); if (cloneModal) cloneModal.style.display = 'none';
  const cloneSecretModal = cloneDoc.querySelector('#secretModal'); if (cloneSecretModal) cloneSecretModal.style.display = 'none';
  let html = '<!DOCTYPE html>\n' + cloneDoc.outerHTML;
  html = html.replace('const OFFLINE_SNAPSHOT = null;', `const OFFLINE_SNAPSHOT = ${snapshotPayload};`);
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' }), url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = `График_${pad(now.getDate())}-${pad(now.getMonth() + 1)}.html`;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function syncWithServer(hasLocalCache, preserveScroll) {
  if (isSyncing || OFFLINE_SNAPSHOT) return;
  if (!navigator.onLine) {
    const status = document.getElementById('syncStatus');
    if (status) { status.style.color = '#d93025'; status.textContent = 'Нет сети\nГрафик не обновляется'; }
    return;
  }
  isSyncing = true;
  const status = document.getElementById('syncStatus');
  status.style.color = '#1a73e8';
  status.textContent = 'Синхронизация...';
  const onLoaded = data => {
    isSyncing = false;
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(data)); } catch (e) {}
    applyData(data, preserveScroll);
    status.style.color = '#1a73e8';
    status.textContent = 'В сети';
  };
  const onLoadError = () => {
    isSyncing = false;
    status.style.color = '#d93025';
    status.textContent = 'Нет сети\nГрафик не обновляется';
  };
  fetch(`${API_URL}?api=1&t=${Date.now()}`, { redirect: 'follow' })
    .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
    .then(onLoaded)
    .catch(onLoadError);
}

function loadTables() {
  const hint = document.getElementById('viewerHint'); if (hint) hint.style.display = 'none';
  updateVpsTabsUI();
  updateEditToggleUI();
  let hasLocalCache = false;
  try { const raw = localStorage.getItem(CACHE_KEY); if (raw) { applyData(JSON.parse(raw), false); hasLocalCache = true; } } catch (e) {}
  syncWithServer(hasLocalCache, false);
  window.addEventListener('online', () => { syncWithServer(!!cachedData, true); });
  window.addEventListener('offline', () => {
    const status = document.getElementById('syncStatus');
    if (status) { status.style.color = '#d93025'; status.textContent = 'Нет сети\nГрафик не обновляется'; }
  });
  window.addEventListener('pagehide', () => {
    if (isVpsArchiveMode) {
      isVpsArchiveMode = false;
      updateEditToggleUI();
      syncVpsViewContainers();
      if (cachedData) {
        vpsWeekActiveCol = renderTable('table3', cachedData.table3 || [], 3);
        vpsSunActiveCol = renderTable('table2', cachedData.table2 || [], 2);
      }
    }
    turnOffAllEditModes();
    resetToCurrentWeeks(true);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      if (isVpsArchiveMode) {
        isVpsArchiveMode = false;
        updateEditToggleUI();
        syncVpsViewContainers();
        if (cachedData) {
          vpsWeekActiveCol = renderTable('table3', cachedData.table3 || [], 3);
          vpsSunActiveCol = renderTable('table2', cachedData.table2 || [], 2);
        }
      }
      turnOffAllEditModes();
      resetToCurrentWeeks(true);
    } else if (document.visibilityState === 'visible') {
      renderTodayDate();
      turnOffAllEditModes();
      resetToCurrentWeeks(true);
      if (navigator.onLine) syncWithServer(!!cachedData, false);
      else {
        const status = document.getElementById('syncStatus');
        if (status) { status.style.color = '#d93025'; status.textContent = 'Нет сети\nГрафик не обновляется'; }
      }
    }
  });
}

function bootApp() {
  renderTodayDate();
  if (isApkApp) document.body.classList.add('apk-mode');
  initColumnSnap('scroll1', 'table1');
  initColumnSnap('scroll2', 'table2');
  initColumnSnap('scroll3', 'table3');
  initVpsSwipeAndBack();
  const input = document.getElementById('secretCodeInput');
  if (input) input.addEventListener('keydown', e => { if (e.key === 'Enter') submitSecretCode(); });
  loadTables();
}

if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', bootApp); else bootApp();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    if (isApkApp) {
      navigator.serviceWorker.getRegistrations().then(regs => {
        regs.forEach(r => r.unregister());
      }).catch(() => {});
      if ('caches' in window) {
        caches.keys().then(keys => {
          keys.forEach(key => caches.delete(key));
        }).catch(() => {});
      }
      return;
    }

    let refreshing = false;
    const reloadOnce = () => {
      if (!refreshing) {
        refreshing = true;
        window.location.reload();
      }
    };
    navigator.serviceWorker.addEventListener('controllerchange', reloadOnce);
    navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then(reg => {
      reg.update().catch(() => {});
      if (reg.waiting) {
        reg.waiting.postMessage({ type: 'SKIP_WAITING' });
      }
      reg.addEventListener('updatefound', () => {
        const newWorker = reg.installing;
        if (!newWorker) return;
        newWorker.addEventListener('statechange', () => {
          if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
            newWorker.postMessage({ type: 'SKIP_WAITING' });
          }
        });
      });
    }).catch(() => {});
  });
}

function checkMaintenanceMode() {
  if (!navigator.onLine || OFFLINE_SNAPSHOT) return;
  fetch('./maintenance.json?t=' + Date.now(), { cache: 'no-store' })
    .then(r => r.ok ? r.json() : null)
    .then(cfg => {
      if (!cfg) return;
      if (cfg.version) {
        const verKey = 'grafik_app_ver_v1';
        let savedVer = '';
        try { savedVer = localStorage.getItem(verKey) || ''; } catch (e) {}
        const currentVer = String(cfg.version);
        if (savedVer !== currentVer) {
          try { localStorage.setItem(verKey, currentVer); } catch (e) {}
          const url = new URL(window.location.href);
          url.searchParams.set('v', currentVer);
          window.location.replace(url.toString());
          return;
        }
      }
      const isPhoneScreen = window.innerWidth <= 768 || isApkApp;
      const overlay = document.getElementById('maintenanceOverlay');
      if (overlay && isPhoneScreen) {
        if (cfg.active) {
          overlay.style.setProperty('display', 'flex', 'important');
        } else {
          overlay.style.setProperty('display', 'none', 'important');
        }
      }
    })
    .catch(() => {});
}

checkMaintenanceMode();
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') checkMaintenanceMode();
});

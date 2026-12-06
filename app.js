const API_HOST = ['script', 'google', 'com'].join('.');
const API_URL = 'https://' + API_HOST + '/macros/s/AKfycbx6nli0VU42FJwE72gfOK4M_Lg0Vd1qftDqaX5WLBa6oUuyEqltuZJYePjubzUAG3XnDg/exec';

const isApkApp = /wv\)|Median|GoNative|WebIntoApp/i.test(navigator.userAgent) || window.location.protocol === 'file:';
const EDITOR_KEY_STORAGE = 'grafik_editor_secret_v2', EXPECTED_SECRET = '8482', CACHE_KEY = 'gas_dual_tables_cache_v86', OFFLINE_SNAPSHOT = null;
let editorSecret = '';
try { editorSecret = localStorage.getItem(EDITOR_KEY_STORAGE) || ''; } catch (e) {}
let isViewOnlyMode = (editorSecret !== EXPECTED_SECRET), isForceReadOnly = false;
let isEditEnabled1 = false, isEditEnabled2 = false, isVpsArchiveMode = false, pendingSecretAction = null;
let cachedData = null, isSyncing = false, mainActiveCol = -1, vpsActiveCol = -1;
const colSliderState = { table1: { idx: 0, max: 0 }, table2: { idx: 0, max: 0 } };
const MONTHS_RU = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];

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
function setTableColumnIndex(tableId, targetIdx, instant) {
  const table = document.getElementById(tableId);
  const state = colSliderState[tableId];
  if (!table || !state) return;
  const headers = table.querySelectorAll('tr:first-child th');
  if (headers.length < 2) return;
  const maxIdx = headers.length - 2;
  state.max = maxIdx;
  const clamped = Math.max(0, Math.min(maxIdx, targetIdx));
  state.idx = clamped;
  const stickyWidth = headers[0].offsetWidth;
  const targetHeader = headers[clamped + 1];
  const offset = targetHeader ? Math.max(0, targetHeader.offsetLeft - stickyWidth) : 0;
  const cells = table.querySelectorAll('th:not(:first-child), td:not(:first-child)');
  const transitionVal = instant ? 'none' : 'transform 0.16s cubic-bezier(0.2, 0.9, 0.3, 1)';
  cells.forEach(cell => {
    cell.style.transition = transitionVal;
    cell.style.transform = `translate3d(-${offset}px, 0, 0)`;
  });
  if (tableId === 'table2') updateVpsNavUI();
}

function resetToCurrentWeeks(instant) {
  if (mainActiveCol > 0) setTableColumnIndex('table1', mainActiveCol - 1, instant);
  if (!isVpsArchiveMode && vpsActiveCol > 0) setTableColumnIndex('table2', vpsActiveCol - 1, instant);
}

function updateVpsNavUI() {
  const state = colSliderState.table2;
  const prevBtn = document.getElementById('vpsPrevWeekBtn');
  const nextBtn = document.getElementById('vpsNextWeekBtn');
  const indicator = document.getElementById('vpsWeekIndicator');
  if (!state || !prevBtn || !nextBtn || !indicator) return;

  prevBtn.disabled = state.idx <= 0;
  nextBtn.disabled = state.idx >= state.max;
  const total = state.max + 1;
  indicator.textContent = total > 0 ? `Неделя ${state.idx + 1} из ${total}` : 'Неделя';
}

function stepVpsWeek(delta) {
  if (isVpsArchiveMode) return;
  const state = colSliderState.table2;
  if (!state) return;
  setTableColumnIndex('table2', state.idx + delta, false);
}
function renderVpsArchiveList() {
  const listEl = document.getElementById('vpsArchiveList');
  if (!listEl) return;
  const prevScrollTop = listEl.scrollTop;
  listEl.innerHTML = '';

  const rows = (cachedData && cachedData.archive2) ? cachedData.archive2 : [];
  if (!rows.length || !rows[0] || rows[0].length <= 1) {
    const empty = document.createElement('div');
    empty.className = 'vps-archive-empty';
    empty.textContent = 'Прошедших недель пока нет.';
    listEl.appendChild(empty);
    return;
  }

  const canEditArchive = !isViewOnlyMode && !isForceReadOnly && !OFFLINE_SNAPSHOT && isEditEnabled2 && isVpsArchiveMode;
  const headerRow = rows[0] || [];
  let whoRowIdx = rows.findIndex((r, i) => i > 0 && /кто/i.test(String(r[0] || '')));
  if (whoRowIdx === -1 && rows.length > 1) whoRowIdx = 1;
  let topicRowIdx = rows.findIndex((r, i) => i > 0 && /тема/i.test(String(r[0] || '')));
  if (topicRowIdx === -1 && rows.length > 2) topicRowIdx = 2;

  const extraRows = rows
    .map((r, idx) => ({ r, idx }))
    .filter(({ idx }) => idx > 0 && idx !== whoRowIdx && idx !== topicRowIdx);

  const attachArchiveEditor = (el, rIdx, cIdx, rawVal, placeholderText) => {
    if (!canEditArchive) return;
    el.contentEditable = 'true';
    el.classList.add('archive-editable');
    if (placeholderText) el.dataset.placeholder = placeholderText;
    el.addEventListener('focus', () => {
      if (el.classList.contains('empty')) {
        el.classList.remove('empty');
        el.textContent = '';
      }
    });
    el.addEventListener('blur', () => {
      const newVal = el.innerText.replace(/\r\n/g, '\n').replace(/\n$/, '').trim();
      if (newVal !== String(rawVal || '').trim()) {
        saveArchiveCell(rIdx, cIdx, newVal);
      } else if (!newVal && placeholderText) {
        el.classList.add('empty');
        el.textContent = placeholderText;
      }
    });
  };

  for (let c = headerRow.length - 1; c >= 1; c--) {
    const rawDate = String(headerRow[c] || '').trim();
    const rawWho = whoRowIdx !== -1 ? String((rows[whoRowIdx] || [])[c] || '').trim() : '';
    const rawTopic = topicRowIdx !== -1 ? String((rows[topicRowIdx] || [])[c] || '').trim() : '';

    if (!rawDate && !rawWho && !rawTopic && !canEditArchive) continue;

    const card = document.createElement('div');
    card.className = 'vps-archive-card';

    const header = document.createElement('div');
    header.className = 'vps-archive-card-header';

    const dateSpan = document.createElement('span');
    dateSpan.className = 'vps-archive-date';
    dateSpan.textContent = canEditArchive
      ? (rawDate || 'Без даты')
      : (rawDate.replace(/\s*воскресенье/i, ' (воскресенье)') || 'Без даты');
    attachArchiveEditor(dateSpan, 0, c, rawDate, 'Без даты');
    header.appendChild(dateSpan);

    if (rawWho || (canEditArchive && whoRowIdx !== -1)) {
      const whoSpan = document.createElement('span');
      whoSpan.className = 'vps-archive-who';
      if (rawWho) {
        whoSpan.textContent = rawWho;
      } else {
        whoSpan.classList.add('empty');
        whoSpan.textContent = 'Имя не указано';
      }
      if (whoRowIdx !== -1) attachArchiveEditor(whoSpan, whoRowIdx, c, rawWho, 'Имя не указано');
      header.appendChild(whoSpan);
    }

    card.appendChild(header);

    if (topicRowIdx !== -1) {
      const topicDiv = document.createElement('div');
      topicDiv.className = 'vps-archive-topic';
      if (rawTopic) {
        topicDiv.textContent = rawTopic;
      } else {
        topicDiv.classList.add('empty');
        topicDiv.textContent = 'Тема не указана';
      }
      attachArchiveEditor(topicDiv, topicRowIdx, c, rawTopic, 'Тема не указана');
      card.appendChild(topicDiv);
    }

    extraRows.forEach(({ r, idx: extraRowIdx }) => {
      const label = String(r[0] || '').trim();
      const val = String(r[c] || '').trim();
      if (!val && !canEditArchive) return;

      const extraDiv = document.createElement('div');
      extraDiv.className = 'vps-archive-extra';

      if (canEditArchive) {
        if (label) {
          const lblSpan = document.createElement('span');
          lblSpan.className = 'vps-archive-extra-label';
          lblSpan.textContent = `${label}: `;
          extraDiv.appendChild(lblSpan);
        }
        const valSpan = document.createElement('span');
        valSpan.className = 'vps-archive-extra-val';
        if (val) {
          valSpan.textContent = val;
        } else {
          valSpan.classList.add('empty');
          valSpan.textContent = '—';
        }
        attachArchiveEditor(valSpan, extraRowIdx, c, val, '—');
        extraDiv.appendChild(valSpan);
      } else {
        extraDiv.textContent = label ? `${label}: ${val}` : val;
      }

      card.appendChild(extraDiv);
    });

    listEl.appendChild(card);
  }

  listEl.scrollTop = prevScrollTop;
}
function syncVpsViewContainers() {
  const scroll2 = document.getElementById('scroll2');
  const archiveList = document.getElementById('vpsArchiveList');
  const navBar = document.getElementById('vpsNavBar');

  if (isVpsArchiveMode) {
    if (scroll2) scroll2.style.display = 'none';
    if (navBar) navBar.style.display = 'none';
    if (archiveList) {
      archiveList.style.display = 'flex';
      renderVpsArchiveList();
    }
  } else {
    if (archiveList) archiveList.style.display = 'none';
    if (scroll2) scroll2.style.display = 'block';
    if (navBar) navBar.style.display = 'flex';
  }
}

function applyVpsArchiveState(enabled) {
  isVpsArchiveMode = enabled;
  isEditEnabled2 = false;
  if (document.activeElement && typeof document.activeElement.blur === 'function') {
    document.activeElement.blur();
  }
  updateEditToggleUI();
  syncVpsViewContainers();
  if (isVpsArchiveMode) {
    const listEl = document.getElementById('vpsArchiveList');
    if (listEl) listEl.scrollTop = 0;
  } else if (cachedData) {
    vpsActiveCol = renderTable('table2', cachedData.table2 || [], 2);
    if (vpsActiveCol > 0) {
      setTableColumnIndex('table2', vpsActiveCol - 1, true);
    } else {
      setTableColumnIndex('table2', 0, true);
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
  if (!isVpsArchiveMode && isViewOnlyMode) {
    pendingSecretAction = { type: 'archive' };
    openSecretModal();
    return;
  }
  applyVpsArchiveState(!isVpsArchiveMode);
}

function updateEditToggleUI() {
  const hidden = Boolean(OFFLINE_SNAPSHOT || isForceReadOnly);
  const active1 = !isViewOnlyMode && isEditEnabled1;
  const active2 = !isViewOnlyMode && isEditEnabled2;

  const vpsBar = document.getElementById('vpsEditBar');
  if (vpsBar) {
    vpsBar.style.display = 'flex';
    vpsBar.classList.toggle('archive-active', isVpsArchiveMode);
  }

  const vpsEditLabel = document.getElementById('vpsEditLabel');
  if (vpsEditLabel) {
    vpsEditLabel.textContent = isVpsArchiveMode ? 'Редактировать архив' : 'Редактировать таблицу';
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
    { btn: document.getElementById('vpsEditToggleBtn'), group: document.getElementById('vpsEditControlGroup'), active: active2, hideItem: hidden }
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
  updateEditToggleUI();
  if (cachedData) {
    if (tableIndex === 1) {
      const idx1 = colSliderState.table1.idx;
      mainActiveCol = renderTable('table1', cachedData.table1, 1);
      setTableColumnIndex('table1', idx1, true);
    } else if (tableIndex === 2) {
      if (isVpsArchiveMode) {
        renderVpsArchiveList();
      } else {
        const idx2 = colSliderState.table2.idx;
        vpsActiveCol = renderTable('table2', cachedData.table2 || [], 2);
        setTableColumnIndex('table2', idx2, true);
      }
    }
  }
}

function turnOffAllEditModes() {
  if (document.activeElement && typeof document.activeElement.blur === 'function') {
    document.activeElement.blur();
  }
  const had1 = isEditEnabled1;
  const had2 = isEditEnabled2;
  isEditEnabled1 = false;
  isEditEnabled2 = false;
  updateEditToggleUI();
  if (cachedData) {
    if (had1) {
      const idx1 = colSliderState.table1.idx;
      mainActiveCol = renderTable('table1', cachedData.table1, 1);
      setTableColumnIndex('table1', idx1, true);
    }
    if (had2) {
      if (isVpsArchiveMode) {
        renderVpsArchiveList();
      } else {
        const idx2 = colSliderState.table2.idx;
        vpsActiveCol = renderTable('table2', cachedData.table2 || [], 2);
        setTableColumnIndex('table2', idx2, true);
      }
    }
  }
}

function toggleEditMode(tableIndex) {
  if (OFFLINE_SNAPSHOT || isForceReadOnly) return;
  const targetIdx = tableIndex === 2 ? 2 : 1;
  if (isViewOnlyMode) {
    pendingSecretAction = { type: 'edit', table: targetIdx };
    openSecretModal();
    return;
  }
  const currentVal = targetIdx === 1 ? isEditEnabled1 : isEditEnabled2;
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
    if (action.type === 'archive') {
      applyVpsArchiveState(true);
    } else {
      applyEditModeState(action.table || 1, true);
    }
  } else if (input) {
    input.value = '';
    input.placeholder = 'Неверный код';
    input.focus();
  }
}
function openVpsSheet() {
  const sheet = document.getElementById('vpsSheet');
  if (!sheet || sheet.classList.contains('open')) return;
  sheet.style.transform = '';
  sheet.classList.add('open');
  try { history.pushState({ vpsOpen: true }, ''); } catch (e) {}
  syncVpsViewContainers();
  requestAnimationFrame(() => {
    if (!isVpsArchiveMode) {
      if (vpsActiveCol > 0) {
        setTableColumnIndex('table2', vpsActiveCol - 1, true);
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
      vpsActiveCol = renderTable('table2', cachedData.table2 || [], 2);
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
  let startX = 0, startY = 0, currentDeltaY = 0, isDragging = false, lockDirection = '', startedInScrolledArea = false;

  const hasScrolledChild = target => {
    let el = target;
    while (el && el !== sheet) {
      if (el.scrollTop > 0) return true;
      el = el.parentElement;
    }
    return false;
  };

  sheet.addEventListener('touchstart', e => {
    if (!sheet.classList.contains('open')) return;
    startX = e.touches[0].clientX;
    startY = e.touches[0].clientY;
    currentDeltaY = 0;
    lockDirection = '';
    startedInScrolledArea = hasScrolledChild(e.target);
    isDragging = true;
  }, { passive: true });

  sheet.addEventListener('touchmove', e => {
    if (!isDragging || startedInScrolledArea) return;
    const dx = e.touches[0].clientX - startX;
    const dy = e.touches[0].clientY - startY;
    if (!lockDirection) {
      if (Math.abs(dx) > 10 || Math.abs(dy) > 10) {
        lockDirection = Math.abs(dy) > Math.abs(dx) ? 'vertical' : 'horizontal';
        if (lockDirection === 'vertical' && sheet.scrollTop <= 0 && dy > 0) {
          sheet.style.transition = 'none';
        }
      }
    }
    if (lockDirection === 'vertical' && sheet.scrollTop <= 0 && dy > 0) {
      currentDeltaY = dy;
      sheet.style.transform = `translate3d(0, ${dy}px, 0)`;
    }
  }, { passive: true });

  const endDrag = () => {
    if (!isDragging) return;
    isDragging = false;
    sheet.style.transition = '';
    if (!startedInScrolledArea && lockDirection === 'vertical' && currentDeltaY > 90) {
      closeVpsSheet(false);
    } else {
      sheet.style.transform = '';
    }
    currentDeltaY = 0;
    lockDirection = '';
    startedInScrolledArea = false;
  };

  sheet.addEventListener('touchend', endDrag, { passive: true });
  sheet.addEventListener('touchcancel', endDrag, { passive: true });
  window.addEventListener('popstate', () => {
    if (sheet.classList.contains('open')) {
      closeVpsSheet(true);
    }
  });
}

function getCurrentWeekLabel(tableIndex) {
  const now = new Date(), day = now.getDay(), diffToMonday = day === 0 ? -6 : 1 - day;
  const targetDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + diffToMonday);
  if (tableIndex === 2) targetDate.setDate(targetDate.getDate() + 6);
  return `${targetDate.getDate()} ${MONTHS_RU.at(targetDate.getMonth())}`;
}
function renderTable(tableId, rows, tableIndex) {
  const table = document.getElementById(tableId);
  table.innerHTML = '';
  if (!rows || !rows.length) return -1;
  const currentWeekLabel = getCurrentWeekLabel(tableIndex);
  let activeCol = -1;
  const recentEdits = (cachedData && cachedData.recentEdits) ? cachedData.recentEdits : {};
  const tableEditFlag = tableIndex === 1 ? isEditEnabled1 : (isEditEnabled2 && !isVpsArchiveMode);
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
    const tr = document.createElement('tr');
    const isSpacer = (tableIndex === 1 && origIdx === 15), isSubHeader = (tableIndex === 1 && origIdx === 16);
    const rowLabel = String(row.at(0) || '').trim();
    const isTemaRow = (tableIndex === 2 && (origIdx === 2 || rowLabel.toLowerCase().includes('тема')));
    if (isSpacer) tr.classList.add('spacer-row');
    if (isSubHeader) tr.classList.add('sub-header-row');
    const isTask3to7 = /^(?:№\s*)?[3-7](?:\D|$)/.test(rowLabel) || (origIdx >= 4 && origIdx <= 8);
    if (tableIndex === 1 && origIdx > 0 && origIdx < 15 && isTask3to7) tr.classList.add('beige-row');

    row.forEach((cellVal, cIdx) => {
      const cell = document.createElement(visualIdx === 0 ? 'th' : 'td');
      let formattedVal = ((visualIdx === 0 || isSubHeader) && cIdx > 0) ? String(cellVal).replace(/\s*воскресенье/i, '\nвоскресенье') : cellVal;
      if (tableIndex === 2 && visualIdx === 0 && cIdx === 0) formattedVal = 'ВПС';
      if (visualIdx === 0 && cIdx > 0 && String(cellVal).includes(currentWeekLabel)) activeCol = cIdx;
      if (tableIndex === 1 && visualIdx > 0 && cIdx > 0 && !isSpacer && !isSubHeader) {
        const hKey = normalizeHeaderKey(headerRow.at(cIdx)), exp = recentEdits[`${tableIndex}_${origIdx}_${hKey}`];
        if (exp && exp > nowMs) cell.classList.add('edited-cell');
      }
      if (isTemaRow && cIdx > 0) {
        cell.classList.add('tema-cell');
        const editor = document.createElement('div');
        editor.className = 'tema-editor';
        editor.textContent = cellVal;
        if (canEdit) {
          editor.contentEditable = 'true';
          editor.addEventListener('blur', () => {
            const newVal = editor.innerText.replace(/\r\n/g, '\n').replace(/\n$/, '');
            if (newVal !== String(cellVal)) saveCell(tableIndex, origIdx, cIdx, newVal, cell);
          });
        }
        cell.appendChild(editor);
      } else {
        cell.textContent = isSpacer ? '' : formattedVal;
        if (canEdit && origIdx > 0 && !isSpacer && !isSubHeader) {
          cell.contentEditable = 'true';
          cell.addEventListener('blur', () => {
            const newVal = cell.innerText.replace(/\r\n/g, '\n').replace(/\n$/, '');
            if (newVal !== String(cellVal)) saveCell(tableIndex, origIdx, cIdx, newVal, cell);
          });
        }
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

  let startX = 0, startY = 0, lockedAxis = '';
  const isThisTableEditing = () => (tableId === 'table1' ? isEditEnabled1 : isEditEnabled2);

  container.addEventListener('touchstart', e => {
    if (isThisTableEditing() && document.activeElement && container.contains(document.activeElement)) return;
    startX = e.touches[0].clientX;
    startY = e.touches[0].clientY;
    lockedAxis = '';
  }, { passive: true });

  container.addEventListener('touchmove', e => {
    if (lockedAxis || !e.touches.length) return;
    const dx = Math.abs(e.touches[0].clientX - startX);
    const dy = Math.abs(e.touches[0].clientY - startY);
    if (dx > 8 || dy > 8) {
      lockedAxis = dx > dy ? 'x' : 'y';
    }
  }, { passive: true });

  container.addEventListener('touchend', e => {
    if (isThisTableEditing() && document.activeElement && container.contains(document.activeElement)) return;
    if (lockedAxis === 'y') return;
    const touch = e.changedTouches && e.changedTouches[0];
    if (!touch) return;
    const dx = touch.clientX - startX;
    const dy = touch.clientY - startY;
    if (Math.abs(dx) <= Math.abs(dy) || Math.abs(dx) < 28) return;
    const state = colSliderState[tableId];
    if (!state) return;
    const nextIdx = dx < 0 ? state.idx + 1 : state.idx - 1;
    setTableColumnIndex(tableId, nextIdx, false);
  }, { passive: true });

  window.addEventListener('resize', () => {
    requestAnimationFrame(() => {
      const state = colSliderState[tableId];
      if (state) setTableColumnIndex(tableId, state.idx, true);
    });
  }, { passive: true });
}
function saveArchiveCell(rowIndex, colIndex, value) {
  if (isViewOnlyMode || isForceReadOnly || OFFLINE_SNAPSHOT || !isEditEnabled2 || !isVpsArchiveMode) return;
  const status = document.getElementById('syncStatus');
  if (status) status.textContent = 'Сохранение...';
  const localStamp = formatClientStamp();

  if (cachedData && cachedData.archive2 && cachedData.archive2.at(rowIndex)) {
    cachedData.archive2.at(rowIndex).splice(colIndex, 1, value);
    cachedData.lastUpdated = localStamp;
    renderLastUpdated(localStamp);
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(cachedData)); } catch (e) {}
    renderVpsArchiveList();
  }

  const onSaved = () => {
    if (!status) return;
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
    if (!status) return;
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
      tableIndex: 3,
      isArchive: true,
      rowIndex: rowIndex,
      colIndex: colIndex,
      value: value
    })
  }).then(onSaved).catch(onError);
}

function saveCell(tableIndex, rowIndex, colIndex, value, cellElement) {
  const tableEditFlag = tableIndex === 1 ? isEditEnabled1 : (isEditEnabled2 && !isVpsArchiveMode);
  if (isViewOnlyMode || isForceReadOnly || OFFLINE_SNAPSHOT || !tableEditFlag) return;
  const status = document.getElementById('syncStatus');
  status.textContent = 'Сохранение...';
  const localStamp = formatClientStamp();
  if (cellElement && tableIndex === 1) cellElement.classList.add('edited-cell');
  if (cachedData) {
    const targetTable = tableIndex === 1 ? cachedData.table1 : cachedData.table2;
    if (targetTable && targetTable.at(rowIndex)) {
      targetTable.at(rowIndex).splice(colIndex, 1, value);
      cachedData.lastUpdated = localStamp;
      const hKey = normalizeHeaderKey((targetTable.at(0) || []).at(colIndex));
      if (!cachedData.recentEdits) cachedData.recentEdits = {};
      cachedData.recentEdits[`${tableIndex}_${rowIndex}_${hKey}`] = Date.now() + 14 * 24 * 60 * 60 * 1000;
      renderLastUpdated(localStamp);
      try { localStorage.setItem(CACHE_KEY, JSON.stringify(cachedData)); } catch (e) {}
    }
  }
  const onSaved = res => {
    const finalStamp = (res && res.stamp) ? res.stamp : localStamp;
    renderLastUpdated(finalStamp);
    if (cachedData) { cachedData.lastUpdated = finalStamp; if (res && res.recentEdits) cachedData.recentEdits = res.recentEdits; try { localStorage.setItem(CACHE_KEY, JSON.stringify(cachedData)); } catch (e) {} }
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
    body: JSON.stringify({ action: 'updateCell', secret: editorSecret, tableIndex: tableIndex, rowIndex: rowIndex, colIndex: colIndex, value: value })
  }).then(() => onSaved(null)).catch(onError);
}
function applyData(data, preserveScroll) {
  const prevIdx1 = colSliderState.table1.idx;
  const prevIdx2 = colSliderState.table2.idx;
  cachedData = data;
  renderLastUpdated(data.lastUpdated || '');
  mainActiveCol = renderTable('table1', data.table1, 1);
  vpsActiveCol = renderTable('table2', data.table2 || [], 2);
  syncVpsViewContainers();
  requestAnimationFrame(() => {
    if (preserveScroll) {
      setTableColumnIndex('table1', prevIdx1, true);
      if (!isVpsArchiveMode) setTableColumnIndex('table2', prevIdx2, true);
    } else {
      if (mainActiveCol > 0) setTableColumnIndex('table1', mainActiveCol - 1, true);
      if (!isVpsArchiveMode && vpsActiveCol > 0) {
        setTableColumnIndex('table2', vpsActiveCol - 1, true);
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
      if (cachedData) vpsActiveCol = renderTable('table2', cachedData.table2 || [], 2);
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
        if (cachedData) vpsActiveCol = renderTable('table2', cachedData.table2 || [], 2);
      }
      turnOffAllEditModes();
      resetToCurrentWeeks(true);
    } else if (document.visibilityState === 'visible') {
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
  if (isApkApp) document.body.classList.add('apk-mode');
  initColumnSnap('scroll1', 'table1');
  initColumnSnap('scroll2', 'table2');
  initVpsSwipeAndBack();
  const input = document.getElementById('secretCodeInput');
  if (input) input.addEventListener('keydown', e => { if (e.key === 'Enter') submitSecretCode(); });
  loadTables();
}

if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', bootApp); else bootApp();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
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

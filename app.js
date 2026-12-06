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
  let offset = targetHeader ? Math.max(0, targetHeader.offsetLeft - stickyWidth) : 0;

  if (tableId === 'table2' && clamped > 0 && targetHeader) {
    const container = document.getElementById('scroll2');
    const visibleArea = container ? (container.clientWidth - stickyWidth) : 0;
    const peekLeft = Math.max(0, Math.floor((visibleArea - targetHeader.offsetWidth) / 2));
    offset = Math.max(0, offset - peekLeft);
  }

  const cells = table.querySelectorAll('th:not(:first-child), td:not(:first-child)');
  const transitionVal = instant ? 'none' : 'transform 0.16s cubic-bezier(0.2, 0.9, 0.3, 1)';
  cells.forEach(cell => {
    cell.style.transition = transitionVal;
    cell.style.transform = `translate3d(-${offset}px, 0, 0)`;
  });
  if (tableId === 'table2') updateVpsNavUI();
}

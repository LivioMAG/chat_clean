const CONFIG_PATH = './supabase-config.json';
const REPORT_TYPE_LABELS = {
  1: 'Ferien',
  2: 'Krankheit',
  3: 'Militär',
  4: 'Unfall',
  5: 'Feiertag',
  6: 'ÜK',
  7: 'Berufsschule'
};
const ABSENCE_TYPE_ORDER = [1, 2, 3, 4, 5, 6, 7];
const DAY_LABELS = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
const DAY_SHORT_LABELS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const COMMISSION_NUMBER_PATTERN = /^[A-Za-z0-9]{8}$/;
const COMMISSION_NUMBER_ERROR = 'Kommissionsnummer muss genau 8 Buchstaben oder Zahlen enthalten.';

const WEEKLY_REPORT_COLUMNS = [
  'id', 'profile_id', 'work_date', 'project_name', 'commission_number', 'abz_typ',
  'total_work_minutes', 'total_adjusted_work_minutes', 'start_time', 'end_time',
  'lunch_break_minutes', 'additional_break_minutes', 'controll', 'updated_at'
].join(', ');
const state = {
  supabase: null, userId: null, authorized: false, accessBlocked: false, busy: false,
  weekOffset: 0, days: [], reports: [], savedCommissions: [], dailyMinutes: 480
};
const byId = (id) => document.getElementById(id);
const elements = {
  serviceStatus: byId('serviceStatus'),
  matrixSavedCommissionSelect: byId('matrixSavedCommissionSelect'),
  matrixCommissionInput: byId('matrixCommissionInput'),
  matrixProjectInput: byId('matrixProjectInput'),
  matrixAbsenceTypeInput: byId('matrixAbsenceTypeInput')
};

function refreshServiceIcons() {
  if (!window.lucide?.createIcons) return;
  window.lucide.createIcons({ attrs: { 'aria-hidden': 'true' }, nameAttr: 'data-lucide' });
}

function setStatus(message, type = 'neutral') {
  if (!elements.serviceStatus) return;
  elements.serviceStatus.textContent = message;
  elements.serviceStatus.dataset.type = type;
}

function parseLocalDate(isoDate) {
  const [year, month, day] = String(isoDate || '').split('-').map(Number);
  if (!year || !month || !day) return new Date(NaN);
  return new Date(year, month - 1, day);
}

function formatLocalDate(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getIsoWeekYear(date) {
  const copy = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNumber = copy.getUTCDay() || 7;
  copy.setUTCDate(copy.getUTCDate() + 4 - dayNumber);
  return copy.getUTCFullYear();
}

function getWeekNumber(date) {
  const copy = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNumber = copy.getUTCDay() || 7;
  copy.setUTCDate(copy.getUTCDate() + 4 - dayNumber);
  const yearStart = new Date(Date.UTC(copy.getUTCFullYear(), 0, 1));
  return Math.ceil((((copy - yearStart) / 86400000) + 1) / 7);
}

function getWeekDays(offset = state.weekOffset) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const monday = new Date(today);
  monday.setDate(today.getDate() - ((today.getDay() + 6) % 7) + (offset * 7));
  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(monday);
    date.setDate(monday.getDate() + index);
    return date;
  });
}

function getMondayOfIsoWeek(year, week) {
  const simple = new Date(Date.UTC(year, 0, 1 + ((week - 1) * 7)));
  const dayNumber = simple.getUTCDay() || 7;
  if (dayNumber <= 4) simple.setUTCDate(simple.getUTCDate() - dayNumber + 1);
  else simple.setUTCDate(simple.getUTCDate() + 8 - dayNumber);
  return new Date(simple.getUTCFullYear(), simple.getUTCMonth(), simple.getUTCDate());
}

function formatWeekInputValue(days = getWeekDays()) {
  return `${getIsoWeekYear(days[0])}-W${String(getWeekNumber(days[0])).padStart(2, '0')}`;
}

function parseWeekInputValue(value) {
  const match = String(value || '').match(/^(\d{4})-W(\d{2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const week = Number(match[2]);
  if (!year || week < 1 || week > 53) return null;
  const monday = getMondayOfIsoWeek(year, week);
  if (getIsoWeekYear(monday) !== year || getWeekNumber(monday) !== week) return null;
  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(monday);
    date.setDate(monday.getDate() + index);
    return date;
  });
}

function formatWeekLabel(days) {
  const formatter = new Intl.DateTimeFormat('de-CH', { day: '2-digit', month: '2-digit', year: 'numeric' });
  return `KW ${getWeekNumber(days[0])} · ${formatter.format(days[0])} – ${formatter.format(days[6])}`;
}

function getWeekOffsetForDays(days) {
  const currentMonday = getWeekDays(0)[0];
  const targetMonday = days?.[0];
  if (!targetMonday) return state.weekOffset;
  currentMonday.setHours(0, 0, 0, 0);
  targetMonday.setHours(0, 0, 0, 0);
  return Math.round((targetMonday - currentMonday) / (7 * 86400000));
}

function parseHoursInput(value) {
  const normalized = String(value || '').trim().replace(',', '.');
  if (!/^(?:[0-9]+(?:\.[0-9]{1,2})?|\.[0-9]{1,2})$/.test(normalized)) return null;
  const hours = Number(normalized);
  if (!Number.isFinite(hours) || hours < 0 || hours > 24) return null;
  return Math.round(hours * 60);
}

function formatHours(minutes) {
  const hours = Number(minutes || 0) / 60;
  if (!hours) return '0 h';
  return `${Number.isInteger(hours) ? hours : hours.toFixed(2).replace('.', ',')} h`;
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function pickFirstFilledValue(record, keys) {
  for (const key of keys) {
    const value = String(record?.[key] ?? '').trim();
    if (value) return value;
  }
  return '';
}

function normalizeSavedCommissionItem(record) {
  if (!record || typeof record !== 'object') return null;
  const commissionNumber = pickFirstFilledValue(record, [
    'commission_number',
    'commissionNumber',
    'kommissionsnummer',
    'Kommissionsnummer',
    'number'
  ]);
  const projectName = pickFirstFilledValue(record, [
    'project_name',
    'projectName',
    'projektname',
    'Projektname',
    'name'
  ]);

  if (!commissionNumber || !projectName) return null;
  return { commission_number: commissionNumber, project_name: projectName };
}

function normalizeSavedCommissions(value) {
  const source = Array.isArray(value) ? value : [];
  const unique = new Map();
  source.forEach((item) => {
    const normalized = normalizeSavedCommissionItem(item);
    if (!normalized) return;
    const key = normalized.commission_number.toLowerCase();
    if (!unique.has(key)) unique.set(key, normalized);
  });
  return Array.from(unique.values()).slice(0, 10);
}

function renderSavedCommissionSelect(selectedCommissionNumber = '') {
  const select = elements.matrixSavedCommissionSelect;
  if (!select) return;
  const commissions = normalizeSavedCommissions(state.savedCommissions);
  select.innerHTML = [
    `<option value="">${commissions.length ? '— Kommission auswählen —' : 'Keine gespeicherten Kommissionen'}</option>`,
    ...commissions.map((item, index) => (
      `<option value="${index}">${escapeHtml(item.project_name)} · ${escapeHtml(item.commission_number)}</option>`
    ))
  ].join('');
  select.disabled = commissions.length === 0;
  const selectedIndex = commissions.findIndex((item) => item.commission_number === selectedCommissionNumber);
  select.value = selectedIndex >= 0 ? String(selectedIndex) : '';
}

function applyMatrixSavedCommission(index) {
  if (index === '') return;
  const item = state.savedCommissions[Number(index)];
  if (!item) return;
  elements.matrixCommissionInput.value = item.commission_number;
  elements.matrixProjectInput.value = item.project_name;
}

function buildReportMatrixRows(reports) {
  const grouped = new Map();
  (reports || []).forEach((entry) => {
    if (Number(entry?.abz_typ || 0) !== 0) return;
    const workDate = parseLocalDate(entry.work_date);
    const dayIndex = (workDate.getDay() + 6) % 7;
    if (dayIndex < 0 || dayIndex > 6) return;

    const projectName = entry.project_name || '—';
    const commissionNumber = entry.commission_number || '—';
    const key = JSON.stringify([projectName, commissionNumber]);
    if (!grouped.has(key)) {
      grouped.set(key, {
        projectName,
        commissionNumber,
        days: Array(7).fill(0),
        total: 0,
        entriesByDay: Array.from({ length: 7 }, () => [])
      });
    }
    const row = grouped.get(key);
    const minutes = Number(entry.total_work_minutes || 0);
    row.days[dayIndex] += minutes;
    row.total += minutes;
    row.entriesByDay[dayIndex].push(entry);
  });
  return Array.from(grouped.values()).sort((a, b) =>
    a.projectName.localeCompare(b.projectName, 'de') || a.commissionNumber.localeCompare(b.commissionNumber, 'de')
  );
}

function buildAbsenceMatrixRows(reports) {
  const grouped = new Map();
  ABSENCE_TYPE_ORDER.forEach((type) => {
    grouped.set(type, {
      type,
      label: REPORT_TYPE_LABELS[type],
      days: Array(7).fill(0),
      total: 0,
      entriesByDay: Array.from({ length: 7 }, () => [])
    });
  });

  (reports || []).forEach((entry) => {
    const type = Number(entry?.abz_typ || 0);
    if (!REPORT_TYPE_LABELS[type]) return;
    const workDate = parseLocalDate(entry.work_date);
    const dayIndex = (workDate.getDay() + 6) % 7;
    if (dayIndex < 0 || dayIndex > 6) return;

    const row = grouped.get(type);
    const minutes = Number(entry.total_work_minutes || 0);
    row.days[dayIndex] += minutes;
    row.total += minutes;
    row.entriesByDay[dayIndex].push(entry);
  });

  return Array.from(grouped.values()).filter((row) => row.entriesByDay.some(entries => entries.length));
}

function renderMatrixDayInputs(container, idPrefix) {
  if (!container) return;
  container.innerHTML = DAY_SHORT_LABELS.map((label, index) => {
    const inputId = `${idPrefix}${index}`;
    return `
      <label class="matrix-day-field" for="${inputId}">
        <span>${escapeHtml(label)}</span>
        <input class="matrix-day-hours-input" id="${inputId}" data-day-index="${index}" type="text" inputmode="decimal" placeholder="0" />
      </label>
    `;
  }).join('');
}

function blockAccess(message) {
  state.accessBlocked = true;
  state.authorized = false;
  state.userId = null;
  state.reports = [];
  state.savedCommissions = [];
  byId('serviceView').hidden = true;
  byId('accessStatus').hidden = false;
  byId('accessStatus').textContent = message;
  document.querySelectorAll('dialog[open]').forEach(dialog => dialog.close());
  byId('reportTableBody').replaceChildren();
  byId('absenceTableBody').replaceChildren();
}

async function requireServiceProfile() {
  // Das Profil wird auch vor dem Speichern frisch aus Supabase gelesen.
  const { data: auth, error: authError } = await state.supabase.auth.getSession();
  const id = auth?.session?.user?.id;
  if (authError || !id || id !== state.userId) {
    blockAccess('Bitte zuerst in der Zeiterfassung anmelden.');
    throw new Error('Keine gültige Sitzung.');
  }
  const { data, error } = await state.supabase.from('app_profiles')
    .select('id, role_label, saved_commissions, weekly_hours')
    .eq('id', id).maybeSingle();
  if (error || state.userId !== id || data?.id !== id || data?.role_label !== 'Service') {
    const message = error ? 'Die Rolle konnte nicht geprüft werden.' : 'Die Rapport-Matrix ist nur für die Rolle «Service» verfügbar.';
    blockAccess(message);
    throw new Error(message);
  }
  state.savedCommissions = normalizeSavedCommissions(data.saved_commissions);
  const weeklyHours = Number(data.weekly_hours) || 40;
  state.dailyMinutes = Math.round(weeklyHours / 5 * 60);
  state.authorized = true;
}

async function fetchWeek(days) {
  const { data, error } = await state.supabase.from('weekly_reports')
    .select(WEEKLY_REPORT_COLUMNS)
    .eq('profile_id', state.userId)
    .gte('work_date', formatLocalDate(days[0]))
    .lte('work_date', formatLocalDate(days[6]))
    .order('work_date', { ascending: true });
  if (error) throw error;
  if (!state.authorized || !Array.isArray(data) || data.some(entry => entry.profile_id !== state.userId)) {
    throw new Error('Bitte die Matrix erneut öffnen.');
  }
  return data;
}

function isControlled(entry) {
  return Boolean(entry.controll?.trim());
}

function cellRestriction(entries) {
  if (entries.some(isControlled)) return 'Kontrollierte Rapporte sind gesperrt.';
  if (entries.length > 1) return 'Diese Zelle enthält mehrere Buchungen. Bitte in der Zeiterfassung einzeln bearbeiten.';
  const entry = entries[0];
  if (!entry) return '';
  const midnight = /^00:00(:00)?$/;
  if (!midnight.test(entry.start_time) || !midnight.test(entry.end_time) ||
      entry.lunch_break_minutes || entry.additional_break_minutes ||
      entry.total_work_minutes !== entry.total_adjusted_work_minutes) {
    return 'Dieser Eintrag enthält Zeitdetails oder Zuschläge. Bitte in der Zeiterfassung bearbeiten.';
  }
  return '';
}

function renderRows(kind, rows) {
  const body = byId(kind + 'TableBody');
  byId(kind + 'Empty').hidden = rows.length > 0;
  body.innerHTML = rows.map((row, rowIndex) => {
    const name = escapeHtml(row.label || row.projectName);
    const commission = row.type ? '' : `<span class="commission-cell">${escapeHtml(row.commissionNumber)}</span>`;
    const cells = row.days.map((minutes, index) => {
      const entries = row.entriesByDay[index];
      const reason = cellRestriction(entries);
      const value = entries.length ? formatHours(minutes) : '+';
      return `<td><button type="button" class="matrix-cell-btn ${entries.length ? 'has-hours' : ''}"
        data-row="${rowIndex}" data-day="${index}" aria-disabled="${Boolean(reason)}"
        aria-label="${name}, ${DAY_LABELS[index]}, ${entries.length ? value : 'Stunden erfassen'}"
        title="${escapeHtml(reason || DAY_LABELS[index])}">
        <span class="day-label">${DAY_SHORT_LABELS[index]}</span>${value.replace(' h', '<span class="unit"> h</span>')}
      </button></td>`;
    }).join('');
    return `<tr><th scope="row">${name}${commission}</th>${cells}<td class="total-cell">${formatHours(row.total)}</td></tr>`;
  }).join('');
  body.onclick = event => {
    const button = event.target.closest('.matrix-cell-btn');
    if (!button || state.busy || !state.authorized) return;
    openCell(rows[Number(button.dataset.row)], Number(button.dataset.day));
  };
}

async function showWeek(offset) {
  await requireServiceProfile();
  const days = getWeekDays(offset);
  const reports = await fetchWeek(days);
  state.days = days;
  state.weekOffset = offset;
  state.reports = reports;
  byId('weekLabel').textContent = formatWeekLabel(days);
  renderRows('report', buildReportMatrixRows(reports));
  renderRows('absence', buildAbsenceMatrixRows(reports));
  byId('accessStatus').hidden = true;
  byId('serviceView').hidden = false;
  const total = reports.reduce((sum, r) => sum + r.total_work_minutes, 0);
  setStatus(`Wochentotal inkl. Absenzen · ${formatHours(total)}`, 'success');
}

function sameCell(a, b) {
  return a.work_date === b.work_date && Number(a.abz_typ || 0) === Number(b.abz_typ || 0) &&
    (Number(a.abz_typ) > 0 || (a.project_name === b.project_name && a.commission_number === b.commission_number));
}

function newEntry(date, row, minutes, notes = '') {
  const absenceType = row.type || 0;
  if (!minutes || minutes < 1 || minutes > 1440) throw new Error('Bitte eine gültige Dauer über 0 Stunden eingeben.');
  if (absenceType && minutes > state.dailyMinutes) {
    throw new Error(`Pro Absenz sind höchstens ${formatHours(state.dailyMinutes)} pro Tag möglich.`);
  }
  if (!absenceType && (!row.projectName || !row.commissionNumber || row.projectName === '—' || row.commissionNumber === '—')) {
    throw new Error('Projekt und Kommissionsnummer fehlen.');
  }
  if (!absenceType && /k/i.test(row.commissionNumber) && !notes.trim()) {
    throw new Error('Bei einer Kommissionsnummer mit K ist eine Bemerkung erforderlich.');
  }
  return {
    // Wie die Zeiterfassung nach Kalenderjahr und ISO-Kalenderwoche filtern.
    profile_id: state.userId, work_date: formatLocalDate(date), year: date.getFullYear(), kw: getWeekNumber(date),
    project_name: row.label || row.projectName, commission_number: row.label || row.commissionNumber,
    abz_typ: absenceType, start_time: '00:00', end_time: '00:00',
    lunch_break_minutes: 0, additional_break_minutes: 0,
    total_work_minutes: minutes, total_adjusted_work_minutes: minutes, notes: notes.trim() || null
  };
}

async function insertEntries(days, payloads, copy = false) {
  if (!payloads.length) throw new Error('Bitte mindestens einen Tag mit Stunden erfassen.');
  await requireServiceProfile();
  const existing = await fetchWeek(days);
  if (payloads.some(row => row.profile_id !== state.userId)) throw new Error('Die Sitzung hat sich geändert.');
  if (copy && existing.length) throw new Error('Die Zielwoche enthält bereits Einträge. Bitte eine leere Woche wählen.');
  if (payloads.some(payload => existing.some(entry => sameCell(entry, payload)))) {
    throw new Error('Für mindestens eine Zelle gibt es bereits einen Eintrag. Bitte die Tageszelle öffnen.');
  }
  const { error } = await state.supabase.from('weekly_reports').insert(payloads);
  if (error) throw error;
}

// Nur die beiden Minutenfelder ändern. Keine Buchungen zusammenführen oder ersetzen.
async function updateHours(entry, minutes) {
  if (!(minutes > 0 && minutes <= 1440) || !entry.updated_at || entry.profile_id !== state.userId) {
    throw new Error('Diese Buchung kann nicht geändert werden.');
  }
  await requireServiceProfile();
  if (entry.abz_typ && minutes > state.dailyMinutes) throw new Error(`Pro Absenz sind höchstens ${formatHours(state.dailyMinutes)} möglich.`);
  const current = (await fetchWeek(state.days)).filter(item => sameCell(item, entry));
  const reason = cellRestriction(current);
  if (reason) throw new Error(reason);
  if (current[0]?.id !== entry.id || current[0].updated_at !== entry.updated_at) {
    throw new Error('Der Eintrag wurde inzwischen geändert. Bitte die Seite neu laden.');
  }
  const { data, error } = await state.supabase.from('weekly_reports')
    .update({ total_work_minutes: minutes, total_adjusted_work_minutes: minutes })
    .eq('id', entry.id).eq('profile_id', state.userId).eq('updated_at', entry.updated_at)
    .select('id').maybeSingle();
  if (error) throw error;
  if (!data) throw new Error('Keine Änderung gespeichert. Bitte die Seite neu laden.');
}

async function runAction(action, dialog = null) {
  if (state.busy || !state.authorized) return;
  state.busy = true;
  const overlay = byId('serviceLoadingOverlay');
  const alert = dialog?.querySelector('[role="alert"]');
  if (dialog) {
    alert.hidden = true;
    dialog.querySelectorAll('button').forEach(btn => { btn.disabled = true; });
    dialog.setAttribute('aria-busy', 'true');
  } else {
    byId('serviceLoadingText').textContent = 'Woche wird geladen …';
    overlay.hidden = false;
  }
  try {
    const offset = await action();
    if (dialog) dialog.close();
    await showWeek(offset ?? state.weekOffset);
  } catch (error) {
    if (dialog?.open) {
      alert.textContent = error.message || 'Bitte Eingaben prüfen.';
      alert.hidden = false;
    } else if (state.authorized) {
      if (dialog) blockAccess('Gespeichert. Die Anzeige konnte nicht aktualisiert werden. Bitte die Seite neu laden.');
      else setStatus(error.message || 'Woche konnte nicht geladen werden.', 'danger');
    }
  } finally {
    state.busy = false;
    overlay.hidden = true;
    if (dialog) {
      dialog.querySelectorAll('button').forEach(btn => { btn.disabled = false; });
      dialog.removeAttribute('aria-busy');
    }
  }
}

function openDialog(id, prepare, save) {
  if (!state.authorized || state.busy) return;
  const dialog = byId(id);
  const form = dialog.querySelector('form');
  form.reset();
  dialog.querySelector('[role="alert"]').hidden = true;
  prepare();
  dialog.oncancel = event => { if (state.busy) event.preventDefault(); };
  dialog.querySelectorAll('button[type="button"]').forEach(btn => { btn.onclick = () => dialog.close(); });
  form.onsubmit = event => {
    event.preventDefault();
    runAction(save, dialog);
  };
  dialog.showModal();
}

function openCell(row, dayIndex) {
  const entries = row.entriesByDay[dayIndex];
  const reason = cellRestriction(entries);
  if (reason) {
    setStatus(reason, 'danger');
    byId('serviceStatus').scrollIntoView({ block: 'nearest' });
    return;
  }
  const entry = entries[0];
  const needsNote = !entry && !row.type && /k/i.test(row.commissionNumber);
  const input = byId('matrixDayHoursInput');
  openDialog('matrixDayDialog', () => {
    byId('matrixDayDialogTitle').textContent = `${DAY_LABELS[dayIndex]} · ${row.label || row.projectName}`;
    byId('matrixDayDialogEyebrow').textContent = entry ? 'Stunden bearbeiten' : 'Stunden erfassen';
    input.value = entry ? String(Number((entry.total_work_minutes / 60).toFixed(2))).replace('.', ',') : '';
    byId('matrixDayNoteField').hidden = !needsNote;
  }, async () => {
    const minutes = parseHoursInput(input.value);
    if (!minutes) throw new Error('Bitte mehr als 0 und maximal 24 Stunden eingeben. Bestehende Stunden bleiben erhalten.');
    if (entry) await updateHours(entry, minutes);
    else await insertEntries(state.days, [newEntry(state.days[dayIndex], row, minutes, byId('matrixDayNote').value)]);
  });
  input.focus();
  input.select();
}

function showNoteField() {
  byId('matrixNoteField').hidden = !/k/i.test(elements.matrixCommissionInput.value);
}

function openWeekEntry(absence) {
  const grid = byId(absence ? 'matrixAbsenceWeekdayInputs' : 'matrixWeekdayInputs');
  openDialog(absence ? 'matrixAbsenceDialog' : 'matrixEntryDialog', () => {
    if (!absence) {
      renderSavedCommissionSelect();
      showNoteField();
    }
    renderMatrixDayInputs(grid, absence ? 'absenceDay' : 'reportDay');
  }, async () => {
    const type = Number(elements.matrixAbsenceTypeInput.value);
    const row = absence ? { type, label: REPORT_TYPE_LABELS[type] } : {
      projectName: elements.matrixProjectInput.value.trim(),
      commissionNumber: elements.matrixCommissionInput.value.trim()
    };
    if (absence && !row.label) throw new Error('Bitte einen Absenztyp wählen.');
    if (!absence && !COMMISSION_NUMBER_PATTERN.test(row.commissionNumber)) throw new Error(COMMISSION_NUMBER_ERROR);
    const note = absence || byId('matrixNoteField').hidden ? '' : byId('matrixNote').value;
    const payloads = [];
    grid.querySelectorAll('input').forEach((input, i) => {
      const minutes = parseHoursInput(input.value.trim() || '0');
      if (minutes === null) throw new Error(`${DAY_LABELS[i]} – bitte 0 bis 24 Stunden angeben.`);
      if (minutes) payloads.push(newEntry(state.days[i], row, minutes, note));
    });
    await insertEntries(state.days, payloads);
  });
}

function copyWeek() {
  const input = byId('matrixCopyWeekInput');
  const rows = buildReportMatrixRows(state.reports);
  const needsNote = rows.some(row => row.total && /k/i.test(row.commissionNumber));
  openDialog('matrixCopyWeekDialog', () => {
    input.value = formatWeekInputValue(getWeekDays(state.weekOffset + 1));
    byId('copyNoteField').hidden = !needsNote;
  }, async () => {
    const days = parseWeekInputValue(input.value);
    if (!days || formatWeekInputValue(days) === formatWeekInputValue(state.days)) {
      throw new Error('Bitte eine andere gültige Kalenderwoche auswählen.');
    }
    const payloads = [];
    for (const row of rows) {
      const note = /k/i.test(row.commissionNumber) ? byId('copyNote').value : '';
      row.days.forEach((minutes, i) => {
        if (minutes) payloads.push(newEntry(days[i], row, minutes, note));
      });
    }
    if (!payloads.length) throw new Error('Keine Projektstunden zum Kopieren vorhanden.');
    await insertEntries(days, payloads, true);
    return getWeekOffsetForDays(days);
  });
}

async function initServicePage() {
  refreshServiceIcons();
  try {
    const response = await fetch(CONFIG_PATH, { cache: 'no-store' });
    if (!response.ok) throw new Error();
    const config = await response.json();
    if (config.supabaseUrl !== 'https://xflljuscywgxfhzdtaju.supabase.co') throw new Error();
    state.supabase = window.supabase.createClient(config.supabaseUrl, config.supabaseAnonKey);
    const { data, error } = await state.supabase.auth.getSession();
    if (error || !data.session?.user?.id) {
      blockAccess('Bitte zuerst in der Zeiterfassung anmelden.');
      return;
    }
    state.userId = data.session.user.id;
    state.supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user?.id !== state.userId) {
        blockAccess('Die Sitzung hat sich geändert. Bitte die Matrix erneut öffnen.');
      }
    });
    await showWeek(0);
  } catch (error) {
    if (!state.accessBlocked) blockAccess('Die Matrix konnte nicht geladen werden. Bitte erneut öffnen.');
  }
}

byId('addReportRowBtn').onclick = () => openWeekEntry(false);
byId('addAbsenceRowBtn').onclick = () => openWeekEntry(true);
byId('copyWeekBtn').onclick = copyWeek;
byId('prevWeekBtn').onclick = () => runAction(() => state.weekOffset - 1);
byId('currentWeekBtn').onclick = () => runAction(() => 0);
byId('nextWeekBtn').onclick = () => runAction(() => state.weekOffset + 1);
elements.matrixCommissionInput.oninput = showNoteField;
elements.matrixSavedCommissionSelect.onchange = event => {
  applyMatrixSavedCommission(event.target.value);
  showNoteField();
};
window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
initServicePage();

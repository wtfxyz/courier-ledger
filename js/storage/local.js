// js/storage/local.js
/**
 * Адаптер localStorage по месячным ключам ledger:YYYY-MM.
 * Единственный модуль проекта, обращающийся к localStorage.
 */
import { STORAGE_KEY_PREFIX } from '../config.js';
import { migrate } from '../model.js';

const MONTH_RE = /^\d{4}-\d{2}$/;
const loadDiagnostics = [];

/** Проверяет формат месяца YYYY-MM. */
function isValidMonth(month) {
  return typeof month === 'string' && MONTH_RE.test(month);
}

/** Возвращает все месячные ключи, найденные в localStorage. */
function collectMonths() {
  const months = [];
  if (typeof localStorage === 'undefined') return months;
  for (let i = 0; i < localStorage.length; i += 1) {
    const key = localStorage.key(i);
    if (typeof key !== 'string' || !key.startsWith(STORAGE_KEY_PREFIX)) continue;
    const month = key.slice(STORAGE_KEY_PREFIX.length);
    if (isValidMonth(month)) months.push(month);
  }
  return months;
}

/**
 * Чистое чтение распарсенного массива месяца (без диагностики).
 * Возвращает null, если ключа нет, JSON битый или значение не массив.
 * @param {string} month
 * @returns {any[] | null}
 */
export function readMonth(month) {
  if (!isValidMonth(month)) return null;
  const key = STORAGE_KEY_PREFIX + month;
  const raw = localStorage.getItem(key);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Возвращает копию списка проблемных записей, выявленных при последней loadAll.
 * @returns {{month: string, id: string|null, error: string}[]}
 */
export function getLoadDiagnostics() {
  return loadDiagnostics.map((d) => ({ ...d }));
}

/**
 * Загружает все записи из localStorage. Битый JSON, не-массивы по ключу
 * месяца и не-объектные элементы внутри массива фиксируются в диагностике
 * (см. getLoadDiagnostics) и не попадают в результат. Ошибки migrate также
 * фиксируются.
 * @returns {object[]} плоский массив записей
 */
export function loadAll() {
  loadDiagnostics.length = 0;
  const result = [];
  for (const month of collectMonths()) {
    const key = STORAGE_KEY_PREFIX + month;
    const raw = localStorage.getItem(key);
    if (!raw) continue;
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      loadDiagnostics.push({ month, id: null, error: 'Битый JSON по ключу месяца' });
      continue;
    }
    if (!Array.isArray(parsed)) {
      loadDiagnostics.push({ month, id: null, error: 'Значение ключа месяца не массив' });
      continue;
    }
    for (const item of parsed) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        loadDiagnostics.push({ month, id: null, error: 'Не-объектный элемент в массиве месяца' });
        continue;
      }
      try {
        result.push(migrate(item));
      } catch (err) {
        loadDiagnostics.push({
          month,
          id: typeof item.id === 'string' ? item.id : null,
          error: err && err.message ? err.message : String(err),
        });
      }
    }
  }
  return result;
}

/**
 * Сохраняет записи месяца под ключом ledger:YYYY-MM.
 * Пустой массив удаляет ключ. Не-массив приводит к ошибке без изменения ключа.
 * @param {string} month
 * @param {object[]} records
 */
export function saveMonth(month, records) {
  if (!isValidMonth(month)) {
    throw new TypeError('Месяц должен быть в формате YYYY-MM');
  }
  if (!Array.isArray(records)) {
    throw new TypeError('records должен быть массивом');
  }
  const key = STORAGE_KEY_PREFIX + month;
  if (records.length === 0) {
    localStorage.removeItem(key);
    return;
  }
  localStorage.setItem(key, JSON.stringify(records));
}

/**
 * Возвращает отсортированный список месяцев "YYYY-MM".
 * @returns {string[]}
 */
export function listMonths() {
  return collectMonths().sort();
}

// END OF FILE

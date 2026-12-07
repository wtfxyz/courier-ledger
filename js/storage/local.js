// js/storage/local.js
/**
 * Адаптер localStorage по месячным ключам ledger:YYYY-MM.
 * Единственный модуль проекта, обращающийся к localStorage.
 */
import { STORAGE_KEY_PREFIX } from '../config.js';
import { migrate } from '../model.js';

const MONTH_RE = /^\d{4}-\d{2}$/;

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
 * Загружает все записи из localStorage, безопасно обрабатывает битый JSON
 * и прогоняет записи через migrate.
 * @returns {object[]} плоский массив записей
 */
export function loadAll() {
  const result = [];
  for (const month of collectMonths()) {
    const key = STORAGE_KEY_PREFIX + month;
    const raw = localStorage.getItem(key);
    if (!raw) continue;
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      continue;
    }
    if (!Array.isArray(parsed)) continue;
    for (const item of parsed) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      try {
        result.push(migrate(item));
      } catch {
        // некорректную запись пропускаем
      }
    }
  }
  return result;
}

/**
 * Сохраняет записи месяца под ключом ledger:YYYY-MM.
 * Пустой массив приводит к удалению ключа.
 * Не-массив (null, undefined, объект, строка, число) приводит к ошибке
 * без изменения существующего ключа месяца.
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

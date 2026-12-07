// js/store.js
/**
 * Единая точка данных в памяти поверх model.js и storage/local.js.
 * Не обращается к DOM, не кэширует агрегаты, не делает сетевых запросов.
 */
import { createRecord, validate } from './model.js';
import { loadAll, saveMonth } from './storage/local.js';

const state = new Map();
const listeners = new Set();

/** Общие поля, разрешённые в патче update. */
const COMMON_PATCH_KEYS = ['date', 'note'];

/** Поля, разрешённые в патче update в зависимости от типа записи. */
const TYPE_PATCH_KEYS = {
  income: ['amount', 'orders', 'minutes', 'km'],
  fuel: ['cost', 'odometer', 'liters', 'full'],
  service: ['cost', 'odometer', 'kind'],
};

/** Двузначная строка. */
function pad2(n) {
  return String(n).padStart(2, '0');
}

/** Обычный объект (не null, не массив, не примитив). */
function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Текущее время как ISO-строка с поясом. */
function nowIso() {
  const d = new Date();
  const offsetMinutes = -d.getTimezoneOffset();
  const sign = offsetMinutes >= 0 ? '+' : '-';
  const abs = Math.abs(offsetMinutes);
  return (
    `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}` +
    `T${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}` +
    `${sign}${pad2(Math.floor(abs / 60))}:${pad2(abs % 60)}`
  );
}

/** Месяц из строки даты YYYY-MM-DD (без парсинга через Date). */
function monthOf(dateStr) {
  return typeof dateStr === 'string' ? dateStr.slice(0, 7) : '';
}

/** Записи состояния, относящиеся к месяцу. */
function recordsOfMonth(month) {
  const out = [];
  for (const rec of state.values()) {
    if (monthOf(rec.date) === month) out.push(rec);
  }
  return out;
}

/** Сохраняет записи месяца в storage-адаптер. */
function persistMonth(month) {
  if (!month) return;
  saveMonth(month, recordsOfMonth(month));
}

/** Уведомляет подписчиков об изменении состояния. */
function notify() {
  const snapshot = list({ includeDeleted: true });
  for (const fn of listeners) {
    try {
      fn(snapshot);
    } catch {
      // не блокируем остальных подписчиков
    }
  }
}

/**
 * Подписывает слушателя на изменения состояния.
 * @param {(records: object[]) => void} fn
 * @returns {() => void} функция отписки
 */
export function subscribe(fn) {
  if (typeof fn !== 'function') {
    throw new TypeError('listener должен быть функцией');
  }
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/**
 * Инициализирует состояние из storage/local.js.
 */
export function init() {
  state.clear();
  for (const rec of loadAll()) {
    if (rec && typeof rec.id === 'string') state.set(rec.id, rec);
  }
  notify();
}

/**
 * Создаёт и сохраняет новую запись.
 * @param {'income'|'fuel'|'service'} type
 * @param {object} input
 * @returns {object}
 */
export function add(type, input) {
  const record = createRecord(type, input);
  const check = validate(record);
  if (!check.ok) {
    throw new Error('Некорректная запись: ' + check.errors.join('; '));
  }
  state.set(record.id, record);
  persistMonth(monthOf(record.date));
  notify();
  return record;
}

/**
 * Обновляет существующую запись.
 * Бросает ошибку, если patch не обычный объект; если запись удалена;
 * если в patch встречаются неизвестные поля (они не записываются).
 * @param {string} id
 * @param {object} patch
 * @returns {object}
 */
export function update(id, patch) {
  if (!isPlainObject(patch)) {
    throw new TypeError('patch должен быть обычным объектом');
  }
  const existing = state.get(id);
  if (!existing) throw new Error('Запись не найдена: ' + id);
  if (existing.deleted === true) {
    throw new Error('Нельзя обновлять удалённую запись');
  }
  const allowed = new Set([
    ...COMMON_PATCH_KEYS,
    ...(TYPE_PATCH_KEYS[existing.type] || []),
  ]);
  const cleanPatch = {};
  for (const key of Object.keys(patch)) {
    if (allowed.has(key)) cleanPatch[key] = patch[key];
  }
  const merged = { ...existing, ...cleanPatch };
  merged.id = existing.id;
  merged.v = existing.v;
  merged.type = existing.type;
  merged.createdAt = existing.createdAt;
  merged.updatedAt = nowIso();
  const check = validate(merged);
  if (!check.ok) {
    throw new Error('Некорректная запись: ' + check.errors.join('; '));
  }
  const oldMonth = monthOf(existing.date);
  const newMonth = monthOf(merged.date);
  state.set(id, merged);
  if (oldMonth !== newMonth) {
    persistMonth(oldMonth);
    persistMonth(newMonth);
  } else {
    persistMonth(newMonth);
  }
  notify();
  return merged;
}

/**
 * Мягкое удаление записи.
 * @param {string} id
 * @returns {object}
 */
export function remove(id) {
  const existing = state.get(id);
  if (!existing) throw new Error('Запись не найдена: ' + id);
  const updated = { ...existing, deleted: true, updatedAt: nowIso() };
  state.set(id, updated);
  persistMonth(monthOf(updated.date));
  notify();
  return updated;
}

/**
 * Возвращает записи с фильтрацией.
 * @param {{from?: string, to?: string, type?: string, includeDeleted?: boolean}} [filter]
 * @returns {object[]}
 */
export function list(filter = {}) {
  const { from, to, type, includeDeleted = false } = filter || {};
  const out = [];
  for (const rec of state.values()) {
    if (!includeDeleted && rec.deleted === true) continue;
    if (type && rec.type !== type) continue;
    if (from && typeof rec.date === 'string' && rec.date < from) continue;
    if (to && typeof rec.date === 'string' && rec.date > to) continue;
    out.push(rec);
  }
  return out;
}

// END OF FILE

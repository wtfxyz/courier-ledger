// js/store.js
/**
 * Единая точка данных в памяти поверх model.js и storage/local.js.
 * Не обращается к DOM, не кэширует агрегаты, не делает сетевых запросов.
 */
import { createRecord, validate } from './model.js';
import {
  loadAll, saveMonth, readMonth, getLoadDiagnostics,
} from './storage/local.js';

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

/**
 * Сохраняет месяц, не теряя чужих элементов из localStorage.
 * Чужими считаются не-объектные элементы и объекты, чей id отсутствует в state
 * глобально. Элементы с id из state, которых нет в этом месяце, отбрасываются
 * (перенос/удаление записи). Затем добавляются актуальные записи месяца из state.
 * @param {string} month
 */
function persistMonth(month) {
  if (!month) return;
  const stateRecords = recordsOfMonth(month);
  const existing = readMonth(month);
  const stateIds = new Set(state.keys());
  const merged = [];
  if (Array.isArray(existing)) {
    for (const el of existing) {
      if (!el || typeof el !== 'object' || Array.isArray(el)) {
        merged.push(el);
      } else if (typeof el.id === 'string' && stateIds.has(el.id)) {
        continue;
      } else {
        merged.push(el);
      }
    }
  }
  for (const rec of stateRecords) merged.push(rec);
  saveMonth(month, merged);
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
 * Загружает все записи, прошедшие migrate (включая невалидные по validate),
 * чтобы их можно было починить через update. Записи, на которых migrate
 * бросил ошибку, в state не попадают, но видны в getLoadDiagnostics().
 */
export function init() {
  state.clear();
  for (const rec of loadAll()) {
    if (rec && typeof rec.id === 'string' && rec.id.trim()) {
      state.set(rec.id, rec);
    }
  }
  notify();
}

/**
 * Записи в state, не прошедшие validate (кандидаты на ремонт через update).
 * @returns {object[]} копии невалидных записей
 */
export function getInvalidRecords() {
  const out = [];
  for (const rec of state.values()) {
    if (!validate(rec).ok) out.push({ ...rec });
  }
  return out;
}

/**
 * Счётчик невалидных записей: невалидные в state + не попавшие в state из-за
 * ошибки migrate (диагностика loadAll).
 * @returns {number}
 */
export function getInvalidRecordCount() {
  let count = 0;
  for (const rec of state.values()) {
    if (!validate(rec).ok) count += 1;
  }
  return count + getLoadDiagnostics().length;
}

/**
 * Создаёт и сохраняет новую запись.
 * @param {'income'|'fuel'|'service'} type
 * @param {object} input
 * @returns {object} копия сохранённой записи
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
  return { ...record };
}

/**
 * Обновляет существующую запись.
 * Бросает ошибку, если patch не обычный объект; если запись удалена.
 * Мусорные поля молча игнорируются. Пустой cleanPatch не меняет updatedAt.
 * Пустая/пробельная note в patch удаляет поле note.
 * @param {string} id
 * @param {object} patch
 * @returns {object} копия обновлённой записи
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
  if (Object.keys(cleanPatch).length === 0) {
    return { ...existing };
  }
  const merged = { ...existing, ...cleanPatch };
  merged.id = existing.id;
  merged.v = existing.v;
  merged.type = existing.type;
  merged.createdAt = existing.createdAt;
  merged.updatedAt = nowIso();

  if ('note' in cleanPatch) {
    const noteVal = merged.note;
    if (noteVal == null) {
      delete merged.note;
    } else if (typeof noteVal !== 'string') {
      throw new TypeError('note должен быть строкой');
    } else {
      const trimmed = noteVal.trim();
      if (!trimmed) delete merged.note;
      else merged.note = trimmed;
    }
  }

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
  return { ...merged };
}

/**
 * Мягкое удаление записи. Повторный remove идемпотентен.
 * @param {string} id
 * @returns {object} копия записи с deleted:true
 */
export function remove(id) {
  const existing = state.get(id);
  if (!existing) throw new Error('Запись не найдена: ' + id);
  const updated = { ...existing, deleted: true, updatedAt: nowIso() };
  state.set(id, updated);
  persistMonth(monthOf(updated.date));
  notify();
  return { ...updated };
}

/**
 * Возвращает записи с фильтрацией (копии).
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
    out.push({ ...rec });
  }
  return out;
}

// END OF FILE

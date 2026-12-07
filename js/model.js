// js/model.js
import {
  SCHEMA_VERSION,
  RECORD_TYPES,
  SOURCES,
  SERVICE_KINDS,
  NOTE_MAX_LENGTH,
} from './config.js';

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_TZ_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;

const pad2 = (n) => String(n).padStart(2, '0');

/** Проверяет тип записи. */
function isRecordType(value) {
  return RECORD_TYPES.includes(value);
}

/** Проверяет источник. */
function isSource(value) {
  return SOURCES.includes(value);
}

/** Проверяет вид обслуживания. */
function isServiceKind(value) {
  return SERVICE_KINDS.includes(value);
}

/** Проверяет конечное число. */
function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

/** Проверяет положительное целое. */
function isPositiveInt(value) {
  return Number.isInteger(value) && value > 0;
}

/** Проверяет дату YYYY-MM-DD без new Date("YYYY-MM-DD"). */
function isValidDateString(value) {
  if (typeof value !== 'string') return false;
  const match = DATE_RE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(year, month - 1, day);
  return (
    date.getFullYear() === year &&
    date.getMonth() === month - 1 &&
    date.getDate() === day
  );
}

/** Форматирует локальную дату как YYYY-MM-DD. */
function formatLocalDate(date = new Date()) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/** Форматирует локальную дату как ISO-строку с поясом. */
function toLocalIso(date = new Date()) {
  const offsetMinutes = -date.getTimezoneOffset();
  const sign = offsetMinutes >= 0 ? '+' : '-';
  const absMinutes = Math.abs(offsetMinutes);
  const offsetHours = pad2(Math.floor(absMinutes / 60));
  const offsetMins = pad2(absMinutes % 60);
  return (
    `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}` +
    `T${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}` +
    `${sign}${offsetHours}:${offsetMins}`
  );
}

/** Проверяет ISO-строку с поясом. */
function isValidIsoWithTz(value) {
  return (
    typeof value === 'string' &&
    ISO_TZ_RE.test(value) &&
    !Number.isNaN(Date.parse(value))
  );
}

/** Стабильный hash для детерминированного id импорта. */
function stableHash(value) {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/** Детерминированный id для tg-import без сохранённого id. */
function makeImportId(type, input) {
  const parts = [
    type,
    input.date || '',
    input.amount ?? '',
    input.cost ?? '',
    input.orders ?? '',
    input.minutes ?? '',
    input.km ?? '',
    input.odometer ?? '',
    input.liters ?? '',
    input.full === true ? '1' : '0',
    input.kind || '',
    input.note || '',
  ];
  return `tg-${type}-${stableHash(parts.join('|'))}`;
}

/** Генерирует UUID или совместимый запасной id. */
function makeUuid() {
  const cryptoObj = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  if (cryptoObj && typeof cryptoObj.randomUUID === 'function') {
    return cryptoObj.randomUUID();
  }
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    cryptoObj.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Нормализует необязательную заметку (trim, cap, пустое -> undefined). */
function normalizeNote(value) {
  if (typeof value !== 'string') return undefined;
  const note = value.trim();
  if (!note) return undefined;
  return note.slice(0, NOTE_MAX_LENGTH);
}

/**
 * Создаёт запись схемы v1.
 * @param {'income'|'fuel'|'service'} type
 * @param {object} input
 * @returns {object}
 */
export function createRecord(type, input = {}) {
  if (!isRecordType(type)) {
    throw new TypeError('Неизвестный тип записи');
  }
  const data = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const source = isSource(data.source) ? data.source : 'app';
  const now = new Date();
  const nowIso = toLocalIso(now);
  const date = data.date == null ? formatLocalDate(now) : data.date;
  if (!isValidDateString(date)) {
    throw new TypeError('Поле date должно быть в формате YYYY-MM-DD');
  }

  const requiredField = type === 'income' ? 'amount' : 'cost';
  const requiredValue = data[requiredField];
  if (!isPositiveInt(requiredValue)) {
    throw new TypeError(`Поле ${requiredField} должно быть положительным целым числом`);
  }

  const createdAt =
    source === 'tg-import' && isValidIsoWithTz(data.createdAt)
      ? data.createdAt
      : nowIso;
  const updatedAt =
    source === 'tg-import' && isValidIsoWithTz(data.updatedAt)
      ? data.updatedAt
      : createdAt;

  let id;
  if (source === 'tg-import' && typeof data.id === 'string' && data.id.trim()) {
    id = data.id.trim();
  } else if (source === 'tg-import') {
    id = makeImportId(type, data);
  } else {
    id = makeUuid();
  }

  const record = {
    id,
    v: SCHEMA_VERSION,
    type,
    date,
    createdAt,
    updatedAt,
    source,
  };

  if (type === 'income') record.amount = requiredValue;
  else record.cost = requiredValue;

  if (type === 'income') {
    if (Number.isInteger(data.orders)) record.orders = data.orders;
    if (Number.isInteger(data.minutes)) record.minutes = data.minutes;
    if (isFiniteNumber(data.km)) record.km = data.km;
  } else if (type === 'fuel') {
    if (Number.isInteger(data.odometer)) record.odometer = data.odometer;
    if (isFiniteNumber(data.liters)) record.liters = data.liters;
    if (typeof data.full === 'boolean') record.full = data.full;
  } else if (type === 'service') {
    if (Number.isInteger(data.odometer)) record.odometer = data.odometer;
    if (isServiceKind(data.kind)) record.kind = data.kind;
  }

  const note = normalizeNote(data.note);
  if (note) record.note = note;

  return record;
}

/**
 * Проверяет структуру и типы записи.
 * @param {object} record
 * @returns {{ok: boolean, errors: string[]}}
 */
export function validate(record) {
  const errors = [];
  if (!record || typeof record !== 'object' || Array.isArray(record)) {
    return { ok: false, errors: ['Запись должна быть объектом'] };
  }

  if (typeof record.id !== 'string' || !record.id.trim()) {
    errors.push('id должен быть непустой строкой');
  }
  if (record.v !== SCHEMA_VERSION) {
    errors.push('v должен быть равен 1');
  }
  if (!isRecordType(record.type)) {
    errors.push('Некорректный type');
  }
  if (!isValidDateString(record.date)) {
    errors.push('date должен быть в формате YYYY-MM-DD');
  }
  if (!isValidIsoWithTz(record.createdAt)) {
    errors.push('createdAt должен быть ISO-строкой с поясом');
  }
  if (!isValidIsoWithTz(record.updatedAt)) {
    errors.push('updatedAt должен быть ISO-строкой с поясом');
  }
  if (!isSource(record.source)) {
    errors.push('Некорректный source');
  }
  if (Object.prototype.hasOwnProperty.call(record, 'deleted') && record.deleted !== true) {
    errors.push('deleted может присутствовать только со значением true');
  }
  if (record.note !== undefined) {
    if (typeof record.note !== 'string' || record.note.length > NOTE_MAX_LENGTH) {
      errors.push('note должен быть строкой не длиннее 80 символов');
    }
  }

  if (record.type === 'income') {
    if (!isPositiveInt(record.amount)) {
      errors.push('income.amount должен быть положительным целым числом');
    }
    if (record.orders !== undefined && !Number.isInteger(record.orders)) {
      errors.push('income.orders должен быть целым числом');
    }
    if (record.minutes !== undefined && !Number.isInteger(record.minutes)) {
      errors.push('income.minutes должен быть целым числом');
    }
    if (record.km !== undefined && !isFiniteNumber(record.km)) {
      errors.push('income.km должен быть числом');
    }
  } else if (record.type === 'fuel') {
    if (!isPositiveInt(record.cost)) {
      errors.push('fuel.cost должен быть положительным целым числом');
    }
    if (record.odometer !== undefined && !Number.isInteger(record.odometer)) {
      errors.push('fuel.odometer должен быть целым числом');
    }
    if (record.liters !== undefined && !isFiniteNumber(record.liters)) {
      errors.push('fuel.liters должен быть числом');
    }
    if (record.full !== undefined && typeof record.full !== 'boolean') {
      errors.push('fuel.full должен быть boolean');
    }
  } else if (record.type === 'service') {
    if (!isPositiveInt(record.cost)) {
      errors.push('service.cost должен быть положительным целым числом');
    }
    if (record.odometer !== undefined && !Number.isInteger(record.odometer)) {
      errors.push('service.odometer должен быть целым числом');
    }
    if (record.kind !== undefined && !isServiceKind(record.kind)) {
      errors.push('service.kind должен быть из справочника');
    }
  }

  return { ok: errors.length === 0, errors };
}

/**
 * Приводит запись к актуальной схеме v1.
 * Не подменяет молча невалидную дату и не создаёт id с undefined.
 * Пустую после trim note удаляет.
 * @param {object} record
 * @returns {object}
 */
export function migrate(record) {
  if (!record || typeof record !== 'object' || Array.isArray(record)) {
    throw new TypeError('Запись должна быть объектом');
  }

  const out = { ...record };
  out.v = SCHEMA_VERSION;

  if (!isSource(out.source)) out.source = 'app';
  if (out.deleted !== true) delete out.deleted;

  if (Object.prototype.hasOwnProperty.call(out, 'note')) {
    if (typeof out.note !== 'string') {
      delete out.note;
    } else {
      const trimmed = out.note.trim();
      if (!trimmed) delete out.note;
      else out.note = trimmed.slice(0, NOTE_MAX_LENGTH);
    }
  }

  if (typeof out.id !== 'string' || !out.id.trim()) {
    if (out.source === 'tg-import') {
      if (!isRecordType(out.type)) {
        throw new TypeError('Невозможно сформировать id: невалидный type для tg-import');
      }
      out.id = makeImportId(out.type, out);
    } else {
      out.id = makeUuid();
    }
  }

  if (!isValidDateString(out.date)) {
    throw new TypeError('Невалидная дата в записи: ' + String(out.date));
  }

  const nowIso = toLocalIso(new Date());
  if (!isValidIsoWithTz(out.createdAt)) out.createdAt = nowIso;
  if (!isValidIsoWithTz(out.updatedAt)) out.updatedAt = out.createdAt;

  return out;
}

// END OF FILE

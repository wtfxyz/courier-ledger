// js/config.js
/**
 * Константы и справочники проекта.
 * Модуль не обращается к DOM, localStorage и сети.
 */

/** Валюта по умолчанию. */
export const DEFAULT_CURRENCY = 'KRW';

/** Текущая версия схемы записи. */
export const SCHEMA_VERSION = 1;

/** Допустимые типы записей. */
export const RECORD_TYPES = Object.freeze(['income', 'fuel', 'service']);

/** Допустимые источники записей. */
export const SOURCES = Object.freeze(['app', 'tg-import']);

/** Виды обслуживания скутера. */
export const SERVICE_KINDS = Object.freeze([
  'oil',
  'belt',
  'brakes',
  'tires',
  'spark_plug',
  'air_filter',
  'battery',
  'other',
]);

/** Максимальная длина заметки. */
export const NOTE_MAX_LENGTH = 80;

/** Префикс ключей хранения. */
export const STORAGE_KEY_PREFIX = 'ledger:';

// END OF FILE

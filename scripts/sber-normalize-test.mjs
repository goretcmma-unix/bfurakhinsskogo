#!/usr/bin/env node
/**
 * Автотест нормализации транзакций — без обращения к банку.
 * Проверяет: определение входящих/исходящих, дедупликацию, маскирование ПДн,
 * расчёт суммы поступлений.
 *
 * Запуск: node scripts/sber-normalize-test.mjs
 */

import { createRequire } from 'node:module'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const {
  normalizeTransactions,
  sumIncomingByCurrency,
  computeSyncWindow,
  isTechnicalDescription,
  MAX_PUBLIC_DESCRIPTION_LENGTH
} = require(join(root, 'out', 'main', 'sber-api', 'index.js'))

const ops = [
  {
    id: 'OP-1',
    date: '2026-01-15',
    amount: 5000,
    currency: 'RUB',
    direction: 'credit',
    payerName: 'Иванов Иван Иванович',
    payerAccount: '40817810099910004312',
    purpose: 'Пожертвование'
  },
  {
    id: 'OP-2',
    date: '2026-01-16',
    amount: -1200,
    currency: 'RUB',
    direction: 'debit',
    counterpartyName: 'ООО Ромашка',
    purpose: 'Оплата услуг'
  },
  {
    id: 'OP-3',
    date: '17.01.2026',
    amount: '2 500,50',
    currency: 'rub',
    direction: 'incoming',
    counterpartyName: 'ООО Добро',
    inn: '7701234567'
  },
  // Дубль OP-1 — должен быть отброшен
  { id: 'OP-1', date: '2026-01-15', amount: 5000, currency: 'RUB', direction: 'credit' },
  // Мусор без даты — отброшен
  { id: 'OP-X', amount: 100, currency: 'RUB' }
]

const { private: priv, public: pub, rejected, duplicates } = normalizeTransactions(ops, '40817810099910004312')

let failures = 0
const check = (name, cond, detail = '') => {
  console.log(`${cond ? '[OK] ' : '[FAIL]'} ${name}${detail ? ' — ' + detail : ''}`)
  if (!cond) failures++
}

check('Всего приватных записей', priv.length === 3, `получено ${priv.length}`)
check('Отброшены некорректные', rejected === 1, `отброшено ${rejected}`)
check('Дубль отсечён при нормализации', duplicates === 1, `дублей ${duplicates}`)
check('Входящих публичных', pub.length === 2, `получено ${pub.length}`)
check('Исходящая не опубликована', !pub.some((p) => p.externalId.includes('OP-2')))
check('Переименовано входящее OP-2 → outgoing', priv.find((p) => p.bankId === 'OP-2')?.direction === 'outgoing')
check('Копейки корректны (2500.50)', pub.find((p) => p.externalId === 'sber:OP-3')?.amount === 2500.5)
check('Валюта приведена к RUB', pub.find((p) => p.externalId === 'sber:OP-3')?.currency === 'RUB')
check('Дата DD.MM.YYYY сконвертирована', pub.find((p) => p.externalId === 'sber:OP-3')?.date === '2026-01-17')

// ПДн: в публичном наборе НЕ должно быть имён/счетов
const publicJson = JSON.stringify(pub)
check('Нет ФИО в публичных данных', !publicJson.includes('Иванов'))
check('Нет ФИО в публичных данных (ООО)', !publicJson.includes('Добро'))
check('Нет номеров счетов в публичных', !publicJson.includes('40817810099910004312'))
check('Нет ИНН в публичных данных', !publicJson.includes('7701234567'))

const totals = sumIncomingByCurrency(pub)
check('Сумма поступлений RUB', totals.RUB === 7500.5, `получено ${JSON.stringify(totals)}`)

// Дедупликация по externalId
const ids = pub.map((p) => p.externalId)
check('Нет дублей в публичном наборе', new Set(ids).size === ids.length, `${ids.length} записей, ${new Set(ids).size} уникальных`)

// --- Регрессия: ФИО внутри составного имени плательщика ---
// Сбер кладёт ФИО в одно поле вместе с названием банка и номером счёта.
// Раньше hasOrgMarker() отбрасывал всю строку («ПАО Сбербанк//...») и в БД
// уходило «Частное лицо», хотя фамилия была в сырых данных.
const donorCases = [
  {
    label: 'ФИО в сегменте // (реальная операция 27.11)',
    op: {
      id: 'NAME-1', date: '2026-11-27', amount: 100, currency: 'RUB', direction: 'credit',
      rurTransfer: { payerName: 'ПАО Сбербанк//ГАЗИЕВА АМИНАТ АСАДУЛАЕВНА//3600718303621//' },
      purpose: 'А;27/11/2026'
    },
    expected: 'ГАЗИЕВА А. А.'
  },
  {
    label: 'ФИО в сегменте // (операция 11.09)',
    op: {
      id: 'NAME-2', date: '2026-09-11', amount: 150, currency: 'RUB', direction: 'credit',
      payerName: 'ПАО Сбербанк//ГАЗИЕВА АМИНАТ АСАДУЛАЕВНА//3600499104337//',
      purpose: 'А;11/09/2026'
    },
    expected: 'ГАЗИЕВА А. А.'
  },
  {
    label: 'ФИО склеено с названием банка',
    op: {
      id: 'NAME-3', date: '2026-11-27', amount: 100, currency: 'RUB', direction: 'credit',
      payerName: 'СБЕРБАНКГАЗИЕВ Г. П. Д. КВ. 5',
      purpose: 'На благотворительность'
    },
    expected: 'ГАЗИЕВ Г. П.'
  },
  {
    label: 'Реестровый платёж остаётся «Сбербанк»',
    op: {
      id: 'NAME-4', date: '2026-11-27', amount: 49.65, currency: 'RUB', direction: 'credit',
      payerName: 'ПРИНЯТЫМ П. С.',
      purpose: 'ПО ПРИНЯТЫМ ПЛАТЕЖАМ С 26/11/2026 ПО 26/11/2026 НА ОБЩУЮ СУММУ 50.00,В Т.Ч.УСЛ.БАНКА:0.35,В КОЛ-ВЕ 1,СОГЛАСНО ЭЛ.РЕЕСТРУ'
    },
    expected: 'СБЕРБАНК'
  },
  {
    label: 'Организация без ФИО не превращается в имя',
    op: {
      id: 'NAME-5', date: '2026-11-27', amount: 100, currency: 'RUB', direction: 'credit',
      payerName: 'ООО Ромашка', purpose: 'Оплата услуг'
    },
    expected: 'ЧАСТНОЕ ЛИЦО'
  },
  {
    label: 'Служебный текст в // не превращается в ФИО',
    op: {
      id: 'NAME-6', date: '2026-11-27', amount: 100, currency: 'RUB', direction: 'credit',
      payerName: 'ПАО Сбербанк//БЕЗНАЛИЧНЫЙ ПЛАТЕЖ//123456//', purpose: 'А;27/11/2026'
    },
    expected: 'ЧАСТНОЕ ЛИЦО'
  },
  {
    label: 'Исходящая организация тоже приводится к UPPERCASE',
    op: {
      id: 'NAME-7', date: '2026-12-07', amount: -99.3, currency: 'RUB', direction: 'debit',
      counterpartyName: 'ООО Ромашка', purpose: 'Оплата услуг'
    },
    expected: 'ООО РОМАШКА'
  }
]

for (const { label, op, expected } of donorCases) {
  const out = normalizeTransactions([op], null)
  const actual = out.private[0]?.counterpartyName ?? null
  check(label, actual === expected, `ожидалось ${JSON.stringify(expected)}, получено ${JSON.stringify(actual)}`)
}

// --- Регрессия: технические и слишком длинные описания не публикуются ---
check(
  'Служебный реестр распознаётся как техническое описание',
  isTechnicalDescription('ПО ПРИНЯТЫМ ПЛАТЕЖАМ С 04/12/2026 ПО 04/12/2026 НА ОБЩУЮ СУММУ 50.00,В Т.Ч.УСЛ.БАНКА:0.35,СОГЛАСНО ЭЛ.РЕЕСТРУ')
)
check('Имя файла .txt распознаётся как техническое описание', isTechnicalDescription('ЭЛ.РЕЕСТР EPS 20261207.txt'))
check('Слово РЕЕСТР распознаётся как техническое описание', isTechnicalDescription('Выгрузка реестра за 07.12.2026'))
check(
  `Описание длиннее ${MAX_PUBLIC_DESCRIPTION_LENGTH} символов скрывается`,
  isTechnicalDescription('а'.repeat(MAX_PUBLIC_DESCRIPTION_LENGTH + 1))
)
check(
  `Обычное описание до ${MAX_PUBLIC_DESCRIPTION_LENGTH} символов остаётся`,
  !isTechnicalDescription('Пожертвование на уставную деятельность')
)

// --- Регрессия: окно синка должно уметь возвращаться назад ---
// Раньше после сдвига курсора прогон смотрел только «вчера–сегодня», поэтому
// операции, потерянные при восстановлении БД, больше никогда не перечитывались.
const syncCfg = {
  lookbackDays: 30,
  maxBackfillDays: 120,
  deepScanEveryMs: 6 * 60 * 60 * 1000,
  timezoneOffsetMinutes: 180
}
const nowMs = Date.parse('2026-11-29T12:00:00Z')
const windowBase = { today: '2026-11-29', config: syncCfg, nowMs }
const normal = computeSyncWindow({
  ...windowBase,
  cursor: {
    lastSyncedDate: '2026-11-28',
    lastAttemptAt: '2026-11-29T11:00:00Z',
    lastSuccessAt: '2026-11-29T11:00:00Z',
    lastDeepScanAt: '2026-11-29T10:00:00Z'
  }
})
check('Обычное окно: курсор − 1 день', normal.fromDate === '2026-11-27' && !normal.deep, JSON.stringify(normal))

const deep = computeSyncWindow({
  ...windowBase,
  cursor: {
    lastSyncedDate: '2026-11-28',
    lastAttemptAt: '2026-11-29T11:00:00Z',
    lastSuccessAt: '2026-11-29T11:00:00Z',
    lastDeepScanAt: '2026-11-29T04:00:00Z'
  }
})
check('Глубокая сверка: 30 дней назад', deep.fromDate === '2026-10-30' && deep.deep, JSON.stringify(deep))

const firstRun = computeSyncWindow({
  ...windowBase,
  cursor: { lastSyncedDate: null, lastAttemptAt: null, lastSuccessAt: null, lastDeepScanAt: null }
})
check('Первый запуск тоже deep', firstRun.deep && firstRun.fromDate === '2026-10-30', JSON.stringify(firstRun))

const explicit = computeSyncWindow({
  ...windowBase,
  options: { fromDate: '2026-11-19', toDate: '2026-11-20' },
  cursor: { lastSyncedDate: '2026-11-28', lastAttemptAt: null, lastSuccessAt: null, lastDeepScanAt: null }
})
check('Явный период не перезаписывается', explicit.fromDate === '2026-11-19' && explicit.toDate === '2026-11-20' && !explicit.deep, JSON.stringify(explicit))

const clamped = computeSyncWindow({
  ...windowBase,
  config: { ...syncCfg, lookbackDays: 200 },
  cursor: { lastSyncedDate: null, lastAttemptAt: null, lastSuccessAt: null, lastDeepScanAt: null }
})
check('Предохранитель maxBackfillDays', clamped.fromDate === '2026-08-01', JSON.stringify(clamped))

console.log('')
console.log(`Публичная запись (пример): ${JSON.stringify(pub[0])}`)
console.log(failures === 0 ? '\nВСЕ ПРОВЕРКИ ПРОЙДЕНЫ' : `\nПРОВАЛЕНО ПРОВЕРОК: ${failures}`)
process.exit(failures === 0 ? 0 : 1)

// node --test src/apps/trip/utils/*.test.mjs
//
// Import d'un voyage depuis un fichier JSON.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { importSummary, parseTripImport } from './tripImport.js'

const base = {
  format: 'loulous-trip',
  version: 1,
  trip: { title: 'Portugal', startDate: '2027-05-12', endDate: '2027-05-14' },
}
const parse = (obj) => parseTripImport(JSON.stringify(obj))

test('un voyage minimal passe', () => {
  const { data, error } = parse(base)
  assert.equal(error, undefined)
  assert.equal(data.trip.title, 'Portugal')
  assert.deepEqual(data.stays, [])
  assert.deepEqual(data.days, {})
})

test('un fichier qui n’est pas du JSON est refusé', () => {
  assert.match(parseTripImport('{pas du json').error, /JSON valide/)
  assert.match(parseTripImport('[]').error, /objet/)
})

test('format ou version inconnus', () => {
  assert.match(parse({ ...base, format: 'wanderlog' }).error, /Format inconnu/)
  assert.match(parse({ ...base, version: 99 }).error, /plus récente/)
})

test('titre et dates du voyage obligatoires', () => {
  assert.match(parse({ ...base, trip: { ...base.trip, title: ' ' } }).error, /titre/)
  assert.match(parse({ ...base, trip: { ...base.trip, endDate: '2027-05-01' } }).error, /précède/)
})

test('hébergement : nom et dates dans l’ordre', () => {
  const stay = { name: 'Alfama', checkIn: { date: '2027-05-12' }, checkOut: { date: '2027-05-14' } }
  assert.equal(parse({ ...base, stays: [stay] }).error, undefined)
  assert.match(parse({ ...base, stays: [{ ...stay, name: '' }] }).error, /nom/)
  assert.match(parse({ ...base, stays: [{ ...stay, checkOut: { date: '2027-05-11' } }] }).error, /précède/)
})

test('trajet : dates dans l’ordre', () => {
  const flight = { mode: 'flight', from: { date: '2027-05-12' }, to: { date: '2027-05-12' } }
  assert.equal(parse({ ...base, transports: [flight] }).error, undefined)
  assert.match(parse({ ...base, transports: [{ ...flight, to: {} }] }).error, /requises/)
})

test('jours : dans les dates du voyage, étapes nommées', () => {
  const ok = { '2027-05-13': { title: 'Sintra', stops: [{ name: 'Pena' }] } }
  const { data } = parse({ ...base, days: ok })
  assert.equal(data.days['2027-05-13'].stops.length, 1)
  assert.match(parse({ ...base, days: { '2027-06-01': { stops: [] } } }).error, /en dehors/)
  assert.match(parse({ ...base, days: { demain: {} } }).error, /AAAA-MM-JJ/)
  assert.match(parse({ ...base, days: { '2027-05-13': { stops: [{ time: '10:00' }] } } }).error, /nom/)
})

test('le résumé compte ce qui sera créé', () => {
  const { data } = parse({
    ...base,
    stays: [{ name: 'A', checkIn: { date: '2027-05-12' }, checkOut: { date: '2027-05-14' } }],
    days: { '2027-05-12': { stops: [{ name: 'x' }, { name: 'y' }] }, '2027-05-13': { stops: [{ name: 'z' }] } },
  })
  assert.deepEqual(importSummary(data), { stays: 1, transports: 0, days: 2, stops: 3 })
})

// Importer un voyage entier depuis un fichier JSON : le voyage, ses
// hébergements, ses trajets réservés et ses jours, en une fois.
//
// Utile pour un voyage préparé ailleurs (un programme écrit avec un
// assistant, un tableur) ou déjà fait, qu'on veut retrouver dans l'app sans
// tout ressaisir étape par étape.
//
// Ce module ne fait que LIRE et VÉRIFIER le fichier ; le nettoyage champ par
// champ est celui des services, à l'écriture (cf. services/importService.js).
// Imports RELATIFS : module testé sous `node --test`.
//
// Format attendu (seuls `trip.title`, `trip.startDate`, `trip.endDate` sont
// obligatoires) :
//
//   {
//     "format": "loulous-trip", "version": 1,
//     "trip": { "title", "startDate": "AAAA-MM-JJ", "endDate", "notes", "companions": [] },
//     "stays": [{ "kind", "name", "lat", "lng", "checkIn": { "date", "time" }, "checkOut", "price", "currency", … }],
//     "transports": [{ "mode", "ref", "from": { "name", "lat", "lng", "date", "time" }, "to": { … }, … }],
//     "days": { "AAAA-MM-JJ": { "title", "notes", "stops": [{ "name", "lat", "lng", "time", "durationMin", "category", "notes" }] } }
//   }

import { isDateKey } from '../../../shared/lib/dates.js'
import { validateTripDates } from './tripDates.js'

export const IMPORT_FORMAT = 'loulous-trip'
export const IMPORT_VERSION = 1

// Mêmes plafonds que les règles Firestore et les services.
const MAX_STOPS_PER_DAY = 40
const MAX_RESERVATIONS = 100

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function hasName(item) {
  return typeof item?.name === 'string' && item.name.trim() !== ''
}

/**
 * Lit le texte d'un fichier d'import. Rend `{ data }` si tout tient, sinon
 * `{ error }` : un message en français, qui dit quoi corriger.
 *
 * `data` : `{ trip, stays, transports, days }`, `days` en map `{ [date]: jour }`
 * limitée aux dates du voyage.
 */
export function parseTripImport(textContent) {
  let raw
  try {
    raw = JSON.parse(textContent)
  } catch {
    return { error: 'Ce fichier n’est pas un JSON valide.' }
  }
  if (!isObject(raw)) return { error: 'Le fichier doit contenir un objet JSON.' }
  if (raw.format !== undefined && raw.format !== IMPORT_FORMAT) {
    return { error: `Format inconnu : « ${raw.format} ».` }
  }
  if (raw.version !== undefined && raw.version > IMPORT_VERSION) {
    return { error: 'Ce fichier vient d’une version plus récente de l’app.' }
  }

  const trip = raw.trip
  if (!isObject(trip)) return { error: 'Il manque le voyage (`trip`).' }
  if (typeof trip.title !== 'string' || !trip.title.trim()) return { error: 'Le voyage n’a pas de titre.' }
  const dateError = validateTripDates(trip.startDate, trip.endDate)
  if (dateError) return { error: dateError }

  const stays = raw.stays ?? []
  const transports = raw.transports ?? []
  if (!Array.isArray(stays) || !Array.isArray(transports)) {
    return { error: '`stays` et `transports` doivent être des listes.' }
  }
  if (stays.length + transports.length > MAX_RESERVATIONS) {
    return { error: `${MAX_RESERVATIONS} réservations maximum par import.` }
  }

  for (const [i, stay] of stays.entries()) {
    const label = `Hébergement n° ${i + 1}`
    if (!isObject(stay) || !hasName(stay)) return { error: `${label} : il manque le nom.` }
    if (!isDateKey(stay.checkIn?.date) || !isDateKey(stay.checkOut?.date)) {
      return { error: `${label} (${stay.name}) : dates d’arrivée et de départ requises.` }
    }
    if (stay.checkOut.date < stay.checkIn.date) {
      return { error: `${label} (${stay.name}) : le départ précède l’arrivée.` }
    }
  }

  for (const [i, transport] of transports.entries()) {
    const label = `Trajet n° ${i + 1}`
    if (!isObject(transport)) return { error: `${label} : format invalide.` }
    if (!isDateKey(transport.from?.date) || !isDateKey(transport.to?.date)) {
      return { error: `${label} : dates de départ et d’arrivée requises.` }
    }
    if (transport.to.date < transport.from.date) return { error: `${label} : l’arrivée précède le départ.` }
  }

  const rawDays = raw.days ?? {}
  if (!isObject(rawDays)) return { error: '`days` doit être un objet { "AAAA-MM-JJ": jour }.' }
  const days = {}
  for (const [date, day] of Object.entries(rawDays)) {
    if (!isDateKey(date)) return { error: `Jour « ${date} » : la clé doit être une date AAAA-MM-JJ.` }
    if (date < trip.startDate || date > trip.endDate) {
      return { error: `Le ${date} est en dehors des dates du voyage.` }
    }
    if (!isObject(day)) return { error: `Le ${date} : format invalide.` }
    const stops = day.stops ?? []
    if (!Array.isArray(stops)) return { error: `Le ${date} : \`stops\` doit être une liste.` }
    if (stops.length > MAX_STOPS_PER_DAY) return { error: `Le ${date} : ${MAX_STOPS_PER_DAY} étapes maximum.` }
    const unnamed = stops.findIndex((s) => !hasName(s))
    if (unnamed >= 0) return { error: `Le ${date}, étape n° ${unnamed + 1} : il manque le nom.` }
    days[date] = { title: day.title, notes: day.notes, stops }
  }

  return { data: { trip, stays, transports, days } }
}

/** Ce que l'import va créer, pour le confirmer avant d'écrire. */
export function importSummary({ stays, transports, days }) {
  return {
    stays: stays.length,
    transports: transports.length,
    days: Object.keys(days).length,
    stops: Object.values(days).reduce((n, d) => n + d.stops.length, 0),
  }
}

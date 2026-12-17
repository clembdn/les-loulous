import { doc, writeBatch } from 'firebase/firestore'
import { db } from '@/shared/lib/firebase.js'
import { newId, stamp } from '../utils/fields.js'
import { tripDays } from '../utils/tripDates.js'
import { tripPlaces } from '../utils/world.js'
import { dayDocPayload } from './daysService.js'
import { reservationFields } from './reservationsService.js'
import { tripFields } from './tripsService.js'
import { partCol, partDoc, tripsCol } from './refs.js'

/**
 * Crée un voyage complet à partir d'un import déjà vérifié
 * (`parseTripImport`) : le voyage, ses hébergements, ses trajets et ses jours
 * dans UN lot — tout arrive, ou rien. Chaque champ passe par le même
 * nettoyage qu'une saisie dans l'app.
 *
 * Rend `{ id, done }` tout de suite, comme `createTrip` : l'écran navigue
 * vers le voyage sans attendre le serveur.
 */
export function importTrip({ trip, stays, transports, days }, currentUid) {
  const ref = doc(tripsCol())
  const meta = stamp(null, currentUid)
  const batch = writeBatch(db)

  const stayDocs = stays.map((s) => reservationFields('stay', s))
  const dayDocs = Object.fromEntries(Object.entries(days).map(([date, day]) => [
    date,
    dayDocPayload(date, {
      title: day.title,
      notes: day.notes,
      // Un identifiant par étape : la frise et la carte s'y accrochent.
      stops: day.stops.map((stop) => ({ ...stop, id: stop.id || newId() })),
    }, null, currentUid),
  ]))

  const fields = tripFields(trip)
  // Résumé des lieux pour la carte du monde, déjà calculé : pas de relecture.
  const places = tripPlaces({ stays: stayDocs, days: dayDocs, dayKeys: tripDays(fields) })
  batch.set(ref, { ...fields, places, ...meta })

  stayDocs.forEach((fieldsOfStay) => batch.set(doc(partCol(ref.id, 'stays')), { ...fieldsOfStay, ...meta }))
  transports.forEach((t) => batch.set(doc(partCol(ref.id, 'transports')), { ...reservationFields('transport', t), ...meta }))
  Object.entries(dayDocs).forEach(([date, payload]) => batch.set(partDoc(ref.id, 'days', date), payload))

  return { id: ref.id, done: batch.commit() }
}

import type { Itinerary, PlaceInput, PlanRequestInput } from "@twc/contracts";
import { router } from "expo-router";
import { deviceLocale } from "./i18n";
import { prepare, startJourney } from "./journey";
import { draftToRequest, type SavedPlace, useDraft, useJourney, useSettings } from "./store";
import { pastTrip } from "./trips";

/**
 * Hand the trip being planned to the routes screen, from where the rider was last seen when no start
 * is set. Null while the start is unknown (no location yet): the routes screen then asks where from.
 */
export function submitDraft(currentLabel: string): PlanRequestInput | null {
  const draft = useDraft.getState();
  const { lastPosition, tpassId, locale } = useSettings.getState();
  const current = lastPosition ? { ...lastPosition, label: currentLabel } : null;
  const req = draftToRequest(draft, current, { locale: locale ?? deviceLocale(), tpassId });
  draft.submit(req);
  return req;
}

/** Open the routes from where the rider is to a place, leaving now: a stop picked on the map. */
export function routesTo(place: PlaceInput, currentLabel: string) {
  useDraft.setState({ from: null, to: place, vias: [], time: null, arriveBy: false, last: false });
  submitDraft(currentLabel);
  router.push("/results");
}

/** A trip that starts at a place: the search opens to ask where to. */
export function routesFrom(place: PlaceInput) {
  useDraft.setState({ from: place, to: null, vias: [], time: null, arriveBy: false, last: false });
  router.push({ pathname: "/search", params: { target: "to", then: "routes" } });
}

/** The rider's saved place a trip goes to, if it goes to one. */
export function savedFor(to: PlaceInput | undefined, saved: readonly SavedPlace[]): SavedPlace | undefined {
  return to && saved.find((p) => p.lat === to.lat && p.lon === to.lon);
}

/**
 * Start following a route. The trip is a copy (a later plan must not change it), the history keeps
 * it, and a trip to a saved place counts toward that place's usual way (lib/usual).
 */
export function startTrip(itinerary: Itinerary) {
  const { to, submitted } = useDraft.getState();
  const settings = useSettings.getState();
  useJourney.getState().start(itinerary, startJourney(prepare(itinerary), Date.now()));
  settings.addPastTrip(pastTrip(itinerary, to));
  const place = savedFor(submitted?.to, settings.savedPlaces);
  if (place && submitted) settings.noteStart(itinerary, place.id, submitted.from);
}

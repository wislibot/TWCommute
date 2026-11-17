import type { Locale, WalkRoute, WalkTurn } from "@twc/contracts";
import { WALK_TURNS } from "@twc/contracts";
import type { OtpClient } from "../otp/client";
import { otpLocale } from "../plan/variables";

/** Walks farther than this (straight line) are not guided: that is a trip to plan, not a walk. */
export const MAX_WALK_METERS = 5000;

export const WALK_QUERY = /* GraphQL */ `
  query Walk($origin: PlanLabeledLocationInput!, $destination: PlanLabeledLocationInput!, $locale: Locale) {
    planConnection(
      origin: $origin
      destination: $destination
      first: 1
      locale: $locale
      modes: { directOnly: true, direct: [WALK] }
    ) {
      edges {
        node {
          legs {
            distance
            duration
            legGeometry { points }
            steps { distance lat lon relativeDirection streetName bogusName }
          }
        }
      }
    }
  }
`;

interface OtpWalkData {
  planConnection: {
    edges: {
      node: {
        legs: {
          distance: number;
          duration: number;
          legGeometry: { points: string } | null;
          steps: {
            distance: number;
            lat: number;
            lon: number;
            relativeDirection: string | null;
            streetName: string | null;
            bogusName: boolean | null;
          }[];
        }[];
      };
    }[];
  } | null;
}

const isTurn = (s: string | null): s is WalkTurn => WALK_TURNS.includes(s as WalkTurn);

/** The walk OTP finds on the street graph between two points, with a step per turn; null if none. */
export async function walkRoute(
  from: { lat: number; lon: number },
  to: { lat: number; lon: number },
  locale: Locale,
  deps: { otp: Pick<OtpClient, "query"> },
): Promise<WalkRoute | null> {
  const place = (p: { lat: number; lon: number }) => ({
    location: { coordinate: { latitude: p.lat, longitude: p.lon } },
  });
  const data = await deps.otp.query<OtpWalkData>(
    WALK_QUERY,
    { origin: place(from), destination: place(to), locale: otpLocale(locale) },
    locale,
  );
  const leg = data.planConnection?.edges[0]?.node.legs[0];
  if (!leg?.legGeometry) return null;
  return {
    distance: leg.distance,
    duration: leg.duration,
    points: leg.legGeometry.points,
    steps: leg.steps.map((s, i) => ({
      lat: s.lat,
      lon: s.lon,
      turn: i === 0 ? "DEPART" : isTurn(s.relativeDirection) ? s.relativeDirection : "CONTINUE",
      // Unnamed ways come back as "path", "sidewalk", "service road": not something to read out.
      ...(s.streetName && !s.bogusName ? { street: s.streetName } : {}),
      distance: s.distance,
    })),
  };
}

import { Easing, type WithTimingConfig } from "react-native-reanimated";
import type { VehicleKind } from "@/lib/modes";

/**
 * Motion tokens (docs/design/feedback/motion.json): curves after Uber's Base Web (things arriving
 * decelerate, things leaving accelerate), and how each vehicle moves. A spring is (duration ms,
 * bounce 0–1), as in Figma; Reanimated takes it as { duration, dampingRatio: 1 - bounce }.
 */
export const Curve = {
  decelerate: Easing.bezier(0.22, 1, 0.36, 1),
  accelerate: Easing.bezier(0.64, 0, 0.78, 0),
  standard: Easing.bezier(0.4, 0, 0.2, 1),
  /** HSR: a long, exact stop that never overshoots. */
  glide: Easing.bezier(0.16, 1, 0.3, 1),
  /** A finger pressing down. */
  press: Easing.bezier(0.2, 0.8, 0.4, 1),
};

export const spring = (duration: number, bounce: number) => ({ duration, dampingRatio: 1 - bounce });

/** How a vehicle on the approach strip moves from stop to stop, by kind. */
export type VehicleMove =
  | { spring: { duration: number; dampingRatio: number } }
  | { duration: number; easing: WithTimingConfig["easing"] };

export const VEHICLE_MOVE: Record<VehicleKind, VehicleMove> = {
  /** Soft suspension, stop-and-go: a spring with a 25% bounce. */
  bus: { spring: spring(450, 0.25) },
  /** Electric and exact: decelerates with no bounce. */
  metro: { duration: 400, easing: Curve.decelerate },
  /** Heavier: a steady pull. */
  train: { duration: 600, easing: Curve.standard },
  hsr: { duration: 900, easing: Curve.glide },
};

/** The bus tilts back pulling away and dips braking (degrees); the train bounces on rail joints (pt). */
export const BUS_TILT = 3;
export const TRA_BOB = 1.5;

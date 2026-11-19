/**
 * Print the map area a region needs (GeoJSON, for `osmium extract -p`): its box plus about 1 km
 * around every stop outside it that the region's trimmed timetables still serve.
 *   OTP_DIR=data/otp-north GTFS_BBOX=120.85,24.67,121.80,25.30 pnpm -s --filter @twc/ingest reach-area
 */
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { reachArea, stopCoordinates } from "./reach";
import { parseBBox } from "./region";
import { readGtfsFiles } from "./zip";

async function main() {
  const otpDir = process.env.OTP_DIR;
  if (!otpDir || !process.env.GTFS_BBOX) throw new Error("Set OTP_DIR and GTFS_BBOX.");
  const box = parseBBox(process.env.GTFS_BBOX);
  const stops = [];
  for (const f of (await readdir(join(otpDir, "gtfs"))).filter((n) => n.endsWith(".gtfs.zip"))) {
    for (const text of readGtfsFiles(await readFile(join(otpDir, "gtfs", f)), ["stops.txt"]).values())
      stops.push(...stopCoordinates(text));
  }
  const area = reachArea(box, stops);
  console.error(
    `${stops.length} stops; map area: the box and ${area.geometry.coordinates.length - 1} strips around outside stops`,
  );
  process.stdout.write(JSON.stringify(area));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

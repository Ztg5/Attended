/**
 * Backfill Venue latitude/longitude. Curated venues (src/lib/venue-coords.ts) are
 * (re)set to their exact coords; any other venue missing coords gets a city-level
 * geocode fallback. ESPN exposes no coordinates.
 *
 *   npx tsx --env-file=.env scripts/backfill-venue-coords.ts
 */
import { prisma } from "../src/lib/db";
import { lookupVenueCoords, resolveVenueCoords } from "../src/lib/venue-coords";

async function main() {
  const venues = await prisma.venue.findMany();
  let updated = 0;
  let geocoded = 0;
  const missing: string[] = [];

  for (const v of venues) {
    const c = lookupVenueCoords(v.name);
    if (c) {
      await prisma.venue.update({ where: { id: v.id }, data: { latitude: c.lat, longitude: c.lng } });
      updated++;
    } else if (v.latitude == null) {
      const g = await resolveVenueCoords(v);
      if (g) {
        await prisma.venue.update({ where: { id: v.id }, data: { latitude: g.lat, longitude: g.lng } });
        geocoded++;
        console.log(`  geocoded ${v.name} (${v.city}) → ${g.lat}, ${g.lng}`);
      } else {
        missing.push(v.name);
      }
    }
  }

  console.log(`Set curated coordinates on ${updated} venue(s); city-geocoded ${geocoded}.`);
  if (missing.length) console.log(`No coords for: ${missing.join(", ")} (add to src/lib/venue-coords.ts).`);
  await prisma.$disconnect();
}

main();

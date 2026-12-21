// Names for the parts of the island, for the place card at the top left. Reads the scene's plan
// (its layout module, read only, shared as app.sceneApi.layout) when it has one; other scenes just
// show their own name. Never probed by URL, so a scene without a plan loads with a clean console.
//
//   const places = await makePlaces(app);   places.at(x, z) -> 'The Pond'
//
// The first area that claims a spot wins, so the small, special places come before the broad ones.

const titleCase = (s) => String(s || 'Isle').replace(/(^|[-_ ])(\w)/g, (_, a, b) => (a ? ' ' : '') + b.toUpperCase());

export async function makePlaces(app) {
  const L = app.sceneApi?.layout || null;
  const island = titleCase(app.sceneName);
  if (!L?.SITES) return { island, at: () => island };

  const S = L.SITES;
  const d = (s, x, z) => Math.hypot(x - s.x, z - s.z);
  const onLine = (pts, x, z) => (L.nearestOnPolyline ? L.nearestOnPolyline(pts, x, z).d : 1e9);
  const h = (x, z) => (L.height ? L.height(x, z) : 0);
  const edge = (x, z) => (L.edgeDist ? L.edgeDist(x, z) : 99);
  const pond = (x, z) => (L.pondDist ? L.pondDist(x, z) : 9);
  const pine = (x, z) => (L.zones?.pine ? L.zones.pine(x, z) : 0);
  const woods = (x, z) => (L.zones?.woods ? L.zones.woods(x, z) : 0);
  const out = L.RIVER_OUT || [];
  const brook = L.RIVER || [];
  const lip = out.length ? out[out.length - 2] : [0, 0];

  const AREAS = [
    ['The Cloud Sea', (x, z) => edge(x, z) < -3],
    ['The Summit', (x, z) => (S.summit && d(S.summit, x, z) < 9) || h(x, z) > 27],
    ['The Mountain Spring', (x, z) => (L.SPRING && d(L.SPRING, x, z) < 7) || (S.springCave && d(S.springCave, x, z) < 5)],
    ['The Upper Falls', (x, z) => L.PLUNGE && d(L.PLUNGE, x, z) < 6],
    ['Windmill Knoll', (x, z) => S.windmill && d(S.windmill, x, z) < 9.5],
    ['The Bee Garden', (x, z) => (S.apiary && d(S.apiary, x, z) < 8.5) || (S.lavender && d(S.lavender, x, z) < 9)],
    ['Oak Hill', (x, z) => S.oak && d(S.oak, x, z) < 10.5],
    ['The Birch Grove', (x, z) => S.birches && d(S.birches, x, z) < 13],
    ['The Footbridge', (x, z) => S.bridge && d(S.bridge, x, z) < 5],
    ['The Edge Falls', (x, z) => Math.hypot(x - lip[0], z - lip[1]) < 9 && edge(x, z) < 10],
    ['The Sheep Meadow', (x, z) => (S.sheep && d(S.sheep, x, z) < 15) || (S.shelter && d(S.shelter, x, z) < 6)],
    ['The South Lookout', (x, z) => S.southLookout && d(S.southLookout, x, z) < 9],
    ['The Orchard', (x, z) => S.orchard && d(S.orchard, x, z) < 11],
    ['The Pond', (x, z) => pond(x, z) < 1.35],
    ['The Homestead', (x, z) =>
      (S.yard && Math.hypot(x - S.yard.x, (z - S.yard.z) * 1.1) < 18) ||
      (S.coop && d(S.coop, x, z) < 7) || (S.run && d(S.run, x, z) < 7) || (S.garden && d(S.garden, x, z) < 8)],
    ['The Brook', (x, z) => brook.length > 1 && onLine(brook, x, z) < 4],
    ['The River', (x, z) => out.length > 1 && onLine(out, x, z) < 5],
    ['The High Ridge', (x, z) => h(x, z) > 17],
    ['The Pine Slopes', (x, z) => pine(x, z) > 0.25 || (z < -24 && h(x, z) > 8)],
    ['The Old Woods', (x, z) => woods(x, z) > 0.2 || x < -46],
    ['The Island Rim', (x, z) => edge(x, z) < 4],
  ];
  return {
    island,
    at(x, z) {
      for (const [name, test] of AREAS) if (test(x, z)) return name;
      return 'The Meadows';
    },
  };
}

// Each row gives the shared outline and the voice it adds when either instrument plays.
const recipes = {
  'drum:keys':    { name: 'Bell Diamond',   sides: 4, lobes: 0, dent: 0,   aspect: .81, wave: 'sine',     pitch: 12, tail: .32, filter: 2300 },
  'chord:keys':   { name: 'Silver Halo',    sides: 0, lobes: 0, dent: 0,   aspect: 1,   wave: 'sine',     pitch: 12, tail: .80, filter: 3400 },
  'bass:keys':    { name: 'Tide',           sides: 0, lobes: 2, dent: .24, aspect: .74, wave: 'triangle', pitch: -12, tail: .50, filter: 520 },
  'guitar:keys':  { name: 'Bright Clover',  sides: 0, lobes: 3, dent: .39, aspect: .93, wave: 'triangle', pitch: 12, tail: .42, filter: 1850 },
  'guzheng:keys': { name: 'Gold Blossom',   sides: 0, lobes: 5, dent: .30, aspect: 1,   wave: 'sine',     pitch: 12, tail: .59, filter: 2850 },
  'chord:drum':   { name: 'Glass Hexagon',  sides: 6, lobes: 0, dent: 0,   aspect: 1,   wave: 'square',   pitch: 0,  tail: .23, filter: 1480 },
  'bass:drum':    { name: 'Low Hammer',     sides: 3, lobes: 0, dent: 0,   aspect: .87, wave: 'sine',     pitch: -12, tail: .25, filter: 460 },
  'drum:guitar':  { name: 'Wood Spark',     sides: 0, lobes: 4, dent: .47, aspect: 1,   wave: 'triangle', pitch: 0,  tail: .20, filter: 1250 },
  'drum:guzheng': { name: 'Bronze Teeth',   sides: 8, lobes: 8, dent: .25, aspect: 1,   wave: 'square',   pitch: 12, tail: .19, filter: 2600 },
  'bass:chord':   { name: 'Deep Orbit',     sides: 0, lobes: 0, dent: 0,   aspect: .53, wave: 'triangle', pitch: -12, tail: .85, filter: 760 },
  'chord:guitar': { name: 'Rose Window',    sides: 6, lobes: 6, dent: .31, aspect: 1,   wave: 'triangle', pitch: 0,  tail: .70, filter: 2100 },
  'chord:guzheng':{ name: 'Seven Rays',     sides: 0, lobes: 7, dent: .41, aspect: 1,   wave: 'sine',     pitch: 12, tail: .72, filter: 3750 },
  'bass:guitar':  { name: 'Low Petals',     sides: 0, lobes: 3, dent: .20, aspect: .68, wave: 'square',   pitch: -12, tail: .40, filter: 560 },
  'bass:guzheng': { name: 'Plucked Kite',   sides: 4, lobes: 2, dent: .20, aspect: 1.28,wave: 'triangle', pitch: 0,  tail: .36, filter: 980 },
  'guitar:guzheng': { name: 'Double Loop',  sides: 0, lobes: 0, dent: 0,   aspect: .65, wave: 'sine',     pitch: 0,  tail: .97, filter: 1930, loop: true },
};

export function fusionRecipe(a, b) {
  return recipes[a < b ? `${a}:${b}` : `${b}:${a}`];
}

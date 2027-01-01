// Appearance schema: catalogue of modular parts, randomiser, validation and combination counting.
// Pure data so the server can validate what clients send. Drawing lives in client/character.js.
import { Rng, clamp } from './util.js';
export const SKINS = ['#ffe3cf', '#f8d3b4', '#efbf96', '#e0a878', '#c98d5c', '#ab7044', '#8a5533', '#684026', '#4b2d1c', '#f3d0c8', '#d8b49a', '#b98a6a'];
export const CURSE_SKINS = ['#8fa3b5', '#7a6f9c', '#5c7a6a', '#a8606a', '#3e4356', '#c9c3b2', '#6f8f4a', '#b37a3c', '#40303f', '#d6d9e6', '#2f5d73', '#8c3a34'];
export const HAIR_COLORS = ['#17161d', '#2c2430', '#4a2f24', '#7a4a2a', '#a8703a', '#d9a94e', '#f0d890', '#eef0f6', '#a9b0c0', '#6a7288', '#c2453a', '#e8763a', '#e58bb0', '#8d5bc0', '#4460c0', '#3f9ac8', '#3fa384', '#7da84a', '#5c1f2c', '#24344f'];
export const CLOTH = ['#1c1e2b', '#2b2f45', '#3a4a78', '#28508c', '#3f8ac0', '#2f7f74', '#3e7a42', '#7c8c3c', '#c7a040', '#c96a2e', '#b03a34', '#7a2436', '#8a4a8c', '#54407e', '#6b4a35', '#a68662', '#d8cbb0', '#f1f1ee', '#a9aeba', '#686d7c', '#e79ab4', '#101014'];
export const EYE_COLORS = ['#22222a', '#5a3822', '#8a5a2a', '#c08a2c', '#3f7a3e', '#3fa08c', '#3f74c8', '#64c4f0', '#8a56c4', '#c43f3f', '#e06a9a', '#8c93a4', '#e8d44a', '#d9dde8'];
export const FACES = ['Round', 'Oval', 'Square', 'Sharp', 'Wide', 'Slim'];
// Eye bitmaps, 3 wide x 3 high, outer->inner. l lash, w white, i iris, d iris dark, . skin
export const EYES = [
  { n: 'Open', p: ['.ll', '.wi', '.wi'] }, { n: 'Wide', p: ['lll', 'wwi', 'wwi'] }, { n: 'Sharp', p: ['l..', '.ll', '.wi'] }, { n: 'Half-lidded', p: ['...', 'lll', '.wi'] },
  { n: 'Round', p: ['.ii', '.wi', '.wi'] }, { n: 'Narrow', p: ['...', 'lll', '.ii'] }, { n: 'Bright', p: ['lll', '.iw', '.ii'] }, { n: 'Droopy', p: ['.ll', 'lwi', '.wi'] },
  { n: 'Closed', p: ['...', '...', 'lll'] }, { n: 'Hollow', p: ['.ll', '.di', '.id'] }, { n: 'Doe', p: ['lll', 'lwi', '.wi'] }, { n: 'Fierce', p: ['ll.', '.li', '.wi'] },
  { n: 'Tiny', p: ['...', '..i', '..i'] }, { n: 'Pale', p: ['.ll', '.ww', '.wi'] }];
export const BROWS = ['None', 'Flat', 'Thick', 'Angry', 'Worried', 'Short', 'Arched', 'Split'];
export const NOSES = ['None', 'Shade', 'Bridge', 'Wide', 'Pointed'];
export const MOUTHS = ['Neutral', 'Smile', 'Frown', 'Open', 'Fang', 'Grin', 'Small', 'Smirk'];
export const EXPRS = ['Default', 'Happy', 'Angry', 'Sad', 'Shocked', 'Focused', 'Smug', 'Tired'];
export const MARKS = ['None', 'Eye scar', 'Cross scar', 'Cheek scar', 'Nose bridge scar', 'Mouth scar', 'Stitches', 'Freckles', 'Beauty mark', 'Birthmark', 'Cheek lines', 'Under-eye lines', 'Forehead sigil', 'Jaw tattoo', 'War paint', 'Third-eye mark', 'Tear trail', 'Cracks', 'Burn'];
export const BODYMARKS = ['None', 'Arm bands', 'Sleeve tattoo', 'Chest sigil', 'Spiral arms', 'Bandaged arms', 'Scarred arms', 'Ink stripes'];
export const HAIR_FRONT = ['None', 'Spiky fringe', 'Swept left', 'Swept right', 'Curtains', 'Straight bangs', 'Messy', 'Slicked back', 'Over one eye', 'Widow peak', 'Choppy', 'Long side fringe', 'Upright', 'Single strand', 'Rolled', 'Heavy fringe', 'Wispy', 'Twin strands'];
export const HAIR_BACK = ['Shaved', 'Short', 'Spiked up', 'Swept back spikes', 'Wild mane', 'Long straight', 'High ponytail', 'Low ponytail', 'Twin tails', 'Bun', 'Topknot', 'Bob', 'Braid', 'Curls', 'Wolf cut', 'Afro', 'Undercut', 'Locs', 'Mohawk', 'Waist-length spikes', 'Half-up', 'Bald'];
export const HAIR_SIDE = ['None', 'Short', 'Sideburns', 'Long locks', 'Jaw length', 'Flared spikes', 'Braids', 'Asymmetric', 'Curled'];
export const HAIR_EXTRA = ['None', 'Antenna', 'Twin antenna', 'Crown spikes', 'Nape tail', 'Ribbon', 'Beads', 'Cowlick', 'Hairpins'];
/** Complete drawn hairstyles; 0 means the hair is assembled from the parts below. Art lives in client/heads.js. */
export const HAIR_STYLE = ['Built from parts', 'Swept-up spikes', 'Raised crown', 'Unruly spikes', 'Tousled', 'Neat side part', 'Long, blunt fringe', 'High tail', 'Jaw-length bob', 'Tied back', 'Twin tufts', 'Over one eye', 'Topknot, shaved sides', 'Braid across the face', 'Three tied locks', 'Close crop', 'Low bun with ribbon', 'Wrapped side locks', 'Fluffy crop', 'Feathered', 'Shaggy layers', 'Long and loose', 'Twin braids', 'Side-shaved sweep', 'Slicked back', 'Half-up knot', 'Soft curls', 'Falling feathers', 'Restless parting', 'Swept-back mane'];
export const HAIR_GRAD = ['Solid', 'Dipped tips', 'Long gradient', 'Streaks', 'Two-tone split', 'Dark roots'];
// t=type flags consumed by the renderer. sleeve 0..1, len = coat tail rows
export const TOPS = [{ n: 'None' }, { n: 'T-shirt', sleeve: .4 }, { n: 'Tank top', sleeve: 0 }, { n: 'Long sleeve', sleeve: .95 }, { n: 'Turtleneck', sleeve: .95, neck: 1 }, { n: 'Shirt & tie', sleeve: .95, tie: 1, collar: 1 }, { n: 'Training gi', sleeve: .5, cross: 1 }, { n: 'Chest wraps', sleeve: 0, wrap: 1 }, { n: 'Striped tee', sleeve: .4, stripe: 1 }, { n: 'Compression', sleeve: .95, tight: 1 }, { n: 'Sweater', sleeve: .95, hem: 1 }, { n: 'Polo', sleeve: .4, collar: 1 }, { n: 'Ringer tee', sleeve: .4, hem: 1, neck2: 1 }, { n: 'Sailor top', sleeve: .5, sailor: 1 }, { n: 'Graphic tee', sleeve: .4, graphic: 1 }, { n: 'Rugby shirt', sleeve: .95, wides: 1, collar: 1 }, { n: 'Sleeveless mock-neck', sleeve: 0, neck: 1, tight: 1 }, { n: 'Tee over long sleeves', sleeve: .95, layered: 1 }];
export const JACKETS = [{ n: 'None' }, { n: 'Academy uniform', sleeve: .95, collar: 2, button: 1, len: 1 }, { n: 'Cropped uniform', sleeve: .95, collar: 2, button: 1, len: -2 }, { n: 'Hooded uniform', sleeve: .95, hood: 1, button: 1, len: 1 }, { n: 'Long uniform coat', sleeve: .95, collar: 2, button: 1, len: 7 }, { n: 'Hoodie', sleeve: .95, hood: 1, pocket: 1, len: 1 }, { n: 'Open jacket', sleeve: .95, open: 1, len: 0 }, { n: 'Blazer', sleeve: .95, open: .5, lapel: 1, len: 1 }, { n: 'Haori', sleeve: .7, wide: 1, open: 1, len: 5, hem: 1 }, { n: 'Kimono robe', sleeve: .8, wide: 1, cross: 1, len: 8 }, { n: 'Vest', sleeve: 0, open: .5, lapel: 1, len: 0 }, { n: 'Trench coat', sleeve: .95, open: .5, collar: 1, lapel: 1, len: 8 }, { n: 'Monk vestment', sleeve: .8, wide: 1, cross: 1, sash: 1, len: 8 }, { n: 'Track jacket', sleeve: .95, zip: 1, stripeSleeve: 1, len: 0 }, { n: 'Sleeveless uniform', sleeve: 0, collar: 2, button: 1, len: 1 }, { n: 'Poncho', sleeve: .6, wide: 1, len: 4, cape: 1 }, { n: 'Suit jacket', sleeve: .95, open: .5, lapel: 1, len: 2 }, { n: 'Tattered coat', sleeve: .7, open: 1, len: 7, torn: 1 }, { n: 'Bomber', sleeve: .95, zip: 1, hem: 1, len: -1 }, { n: 'Double-breasted uniform', sleeve: .95, collar: 2, dbl: 1, len: 2 }, { n: 'Asymmetric uniform', sleeve: .95, collar: 2, asym: 1, len: 3 }, { n: 'Bolero uniform', sleeve: .95, collar: 2, button: 1, len: -4 }, { n: 'Puff-sleeve uniform', sleeve: .95, puff: 1, collar: 2, button: 1, len: 0 }, { n: 'Sleeveless long coat', sleeve: 0, collar: 2, button: 1, len: 7 }, { n: 'Mantled uniform', sleeve: .95, collar: 2, button: 1, mantle: 3, len: 1 }, { n: 'Belted tunic', sleeve: .95, collar: 2, button: 1, waist: 1, len: 4 }, { n: 'Rolled-sleeve uniform', sleeve: .52, collar: 2, button: 1, len: 1 }, { n: 'Open long uniform', sleeve: .95, open: 1, hem: 1, len: 7 }, { n: 'Uniform dress', sleeve: .95, collar: 2, button: 1, waist: 1, closed: 1, len: 5 }, { n: 'Sleeveless uniform dress', sleeve: 0, collar: 2, button: 1, waist: 1, closed: 1, len: 5 }, { n: 'Wrap uniform', sleeve: .8, wide: 1, cross: 1, len: 2 }, { n: 'Cropped hood uniform', sleeve: .95, hood: 1, button: 1, len: -2 }, { n: 'Varsity jacket', sleeve: .95, button: 1, hem: 1, len: -1, sleeve2: 1, letter: 1 }, { n: 'Fur-collared coat', sleeve: .95, open: .5, fur: 1, len: 7 }, { n: 'Souvenir jacket', sleeve: .95, zip: 1, hem: 1, len: -1, emblem: 1 }, { n: 'Cardigan', sleeve: .95, open: .5, button: 1, pocket: 1, len: 2 }, { n: 'Sleeveless hooded coat', sleeve: 0, hood: 1, open: .5, len: 6 }, { n: 'Combat vest', sleeve: 0, zip: 1, pouches: 1, len: 0 }, { n: 'Piped uniform', sleeve: .95, collar: 2, button: 1, trim: 1, len: 2 }, { n: 'Quilted jacket', sleeve: .95, zip: 1, quilt: 1, len: 0 }];
export const PANTS = [{ n: 'Slim', len: .92 }, { n: 'Loose', len: .92, wide: 1 }, { n: 'Hakama', len: 1, wide: 2 }, { n: 'Shorts', len: .45, wide: 1 }, { n: 'Joggers', len: .9, cuff: 1, line: 1 }, { n: 'Skirt', skirt: 4, len: 0 }, { n: 'Long skirt', skirt: 7, len: 0 }, { n: 'Cargo', len: .92, wide: 1, pocket: 1 }, { n: 'Martial baggy', len: .85, wide: 2, cuff: 1 }, { n: 'Torn', len: .8, torn: 1 }, { n: 'Leggings + shorts', len: .95, over: 1 }, { n: 'Pleated uniform skirt', skirt: 5, len: 0, pleat: 1 }, { n: 'Skirt + tights', skirt: 4, len: 0, hose: 0 }, { n: 'Pleated skirt + knee socks', skirt: 5, len: 0, pleat: 1, hose: .52 }, { n: 'Long flared skirt', skirt: 8, len: 0, flare: 1 }, { n: 'Skirt over trousers', skirt: 4, len: .92 }, { n: 'Culottes', len: .62, wide: 2 }, { n: 'Wide trousers', len: .95, wide: 2 }, { n: 'Capri', len: .68 }, { n: 'Shorts + tights', len: .36, wide: 1, hose: .3 }, { n: 'Striped trousers', len: .92, stripe: 1 }, { n: 'Patched jeans', len: .92, patch: 1 }, { n: 'Strapped trousers', len: .92, strap: 1 }, { n: 'Striped track pants', len: .9, wide: 1, cuff: 1, stripe: 1 }];
export const SHOES = [{ n: 'Barefoot' }, { n: 'Sneakers', sole: 1, h: .12 }, { n: 'Boots', h: .4 }, { n: 'Tall boots', h: .65 }, { n: 'Dress shoes', h: .1 }, { n: 'Sandals', h: .06, open: 1 }, { n: 'Foot wraps', h: .35, wrap: 1 }, { n: 'High-tops', sole: 1, h: .25 }, { n: 'Loafers + socks', h: .1, sock: .4 }, { n: 'Geta', sole: 2, h: .05, open: 1 }, { n: 'Combat boots', h: .42, sole: 3, lace: 1 }, { n: 'Platform sneakers', sole: 1, h: .2, plat: 1 }, { n: 'Split-toe boots', h: .5 }, { n: 'Slides + socks', h: .04, open: 1, sock: .3 }];
export const GLOVES = [{ n: 'None' }, { n: 'Gloves', l: .82 }, { n: 'Fingerless', l: .74, open: 1 }, { n: 'Gauntlets', l: .6 }, { n: 'Hand wraps', l: .7, wrap: 1 }, { n: 'Long gloves', l: .45 }, { n: 'Left glove only', l: .8, left: 1 }, { n: 'Bracers', l: .62, open: 1 }];
export const BELTS = [{ n: 'None' }, { n: 'Belt', buckle: 1 }, { n: 'Sash', w: 2, tail: 1 }, { n: 'Obi', w: 3 }, { n: 'Utility belt', pouch: 1 }, { n: 'Rope', rope: 1, tail: 1 }, { n: 'Double belt', w: 2, buckle: 1 }];
export const HATS = ['None', 'Headband', 'Beanie', 'Cap', 'Straw hat', 'Witch hat', 'Hood up', 'Fox mask (side)', 'Goggles', 'Headphones', 'Flower', 'Horn band', 'Bandana', 'Halo ring', 'Cat ears', 'Crown'];
export const FACEWEAR = ['None', 'Glasses', 'Round glasses', 'Sunglasses', 'Blindfold', 'Eyepatch', 'Surgical mask', 'High collar mask', 'Oni half mask', 'Bandaged eyes', 'Monocle', 'Full wrap'];
export const NECK = ['None', 'Scarf', 'Long scarf', 'Choker', 'Prayer beads', 'Chain', 'Necktie loose', 'Bandage'];
export const BACK = ['None', 'Cape', 'Short cape', 'Backpack', 'Weapon wrap', 'Scroll', 'Paper wings', 'Quiver', 'Tattered cloak'];
export const EARS = ['None', 'Studs', 'Hoops', 'Tassels', 'Gauges'];
// Cursed spirit parts
export const FORMS = [{ n: 'Humanoid' }, { n: 'Gaunt', thin: 1, tall: 2 }, { n: 'Hulking', hulk: 1 }, { n: 'Serpentine', noLegs: 'snake' }, { n: 'Floating wraith', noLegs: 'wisp' }, { n: 'Blob', blob: 1 }, { n: 'Beast', beast: 1 }, { n: 'Insectoid', bug: 1, thin: 1 }];
export const CHEADS = ['Human', 'Skull', 'Bulbous', 'Maw', 'Volcano', 'Bark', 'Eyeless', 'Long snout', 'Octopus', 'Split'];
export const CEYES = ['Normal', 'Single eye', 'Three eyes', 'Four eyes', 'Scattered eyes', 'Vertical slit', 'Hollow glow', 'Eye stalks', 'None'];
export const HORNS = ['None', 'Small', 'Oni pair', 'Single', 'Ram', 'Antlers', 'Crown of spikes', 'Broken', 'Branches', 'Fin'];
export const CMASKS = ['None', 'Bone half', 'Porcelain', 'Noh smile', 'Iron muzzle', 'Cracked', 'Paper talisman'];
export const CMOUTHS = ['None', 'Fangs', 'Wide grin', 'Vertical', 'Stitched', 'Tusks', 'Belly mouth'];
export const TAILS = ['None', 'Whip', 'Spiked', 'Fishtail', 'Twin', 'Vine'];
export const SPIKES = ['None', 'Dorsal', 'Shoulders', 'Quills', 'Plant growth', 'Crystal'];
export const PATTERNS = ['Plain', 'Stripes', 'Patches', 'Stitch seams', 'Scales', 'Veins', 'Spots', 'Two-tone', 'Dark limbs', 'Mottled'];
/** Marks are written in one hand. Every set is put together from the same few strokes, and the thirtieth is the one the others were copied from:
    a small crown on the brow, a bar across the nose, a line under each eye and down the jaw, two rings round each upper arm and each wrist, a dot in a circle
    on both shoulders, lines from there to the breastbone in front and to the spine behind, strokes at the sides of the belly, and rings at the ankles.
    A stroke is a list of points: how far from the middle (both sides get it), then the row. */
const BROWM = ['', '01 21 02 12 22', '01 12 23', '02 22', '01 02 03', '13 23 33', '31 22 13', '02 11 13', '01 11 22 32'], NOSEM = ['', '08 18', '07 08', '07 08 18'], CHEEKM = ['', '38 48', '38 48 57 56', '38 39', '48 57 39', '48 49 58', '38 49 58 56', '38 48 39 29'], JAWM = ['', '49 3a', '1a', '29 2a', '0a 09', '1a 3a 49'],
  ARMS = { b: ['', '27-36', '18-27 36-45', '14-22 27-35 4-48'], w: ['', '74-83', '66-74 82-9', '6-67 72-79 84-91'] },
  FRONTM = ['', '31 22 13 43 34 25 36 37', '21 12 03 14 25 06', '02 12 23 24 15 05', '01 02 03 04 05 06 13 15', '22 32 24 34 26 36', '01 11 21 32 42 05 15', '03 22 24 02 04 23', '21 22 33 34 35 26'], BACKM = ['', '31 22 23 14 15 06 34 35', '21 12 03 14 25 34', '01 02 03 04 05 06 22 32', '22 32 24 34 26 36', '02 13 24 15 06 33'];
const marks = (n, brow, nose, cheek, jaw, b, w, sh, front, back, l, e = 0) => ({ n, f: [BROWM[brow], NOSEM[nose], CHEEKM[cheek], JAWM[jaw]].filter(Boolean).join(' '), a: [ARMS.b[b], ARMS.w[w]].filter(Boolean).join(' '), c: front, t: FRONTM[front], k: BACKM[back], s: sh, l, ...(e ? { e } : {}) });
export const MARKSETS = [
  { n: 'None', f: '', a: '', c: 0, t: '', k: '', s: 0, l: 0 },
  marks('Crowned Lines', 1, 0, 1, 1, 1, 1, 2, 6, 3, 1), marks('Second Gaze', 0, 1, 7, 0, 2, 1, 1, 1, 1, 0, 1), marks('Weeping Ink', 3, 0, 3, 2, 1, 2, 0, 8, 5, 1), marks('Split Mask', 4, 2, 0, 4, 3, 0, 3, 4, 3, 0), marks('Tiger', 0, 1, 6, 1, 3, 3, 0, 5, 4, 2), marks('Third Lid', 7, 0, 1, 0, 0, 2, 3, 7, 5, 1), marks('Thorned Jaw', 0, 0, 5, 5, 2, 3, 2, 2, 2, 0), marks('Ladder', 0, 2, 3, 1, 3, 3, 0, 4, 4, 2), marks('Eclipse', 7, 1, 0, 2, 1, 1, 3, 3, 5, 1), marks('Barbed Cheeks', 0, 0, 6, 3, 0, 2, 1, 7, 2, 1),
  marks('Horn Roots', 6, 0, 0, 1, 2, 0, 1, 6, 2, 0), marks('Shattered', 2, 2, 4, 3, 1, 3, 0, 2, 3, 1), marks('Serpent', 8, 0, 4, 5, 3, 2, 2, 8, 1, 2), marks('Blindfold Stain', 5, 3, 7, 0, 0, 1, 0, 6, 3, 0), marks('Quill', 2, 0, 5, 1, 0, 3, 2, 5, 5, 0), marks('Hanging Bells', 3, 1, 3, 5, 2, 2, 3, 7, 3, 1), marks('Butcher', 0, 3, 5, 5, 2, 0, 2, 2, 4, 1), marks('Sutra', 4, 1, 3, 4, 3, 3, 1, 4, 3, 2), marks('Moth', 8, 2, 6, 0, 1, 2, 3, 3, 2, 0), marks('Drowned', 5, 1, 2, 2, 2, 2, 0, 5, 4, 2),
  marks('Broken Seal', 2, 1, 0, 1, 1, 1, 1, 2, 5, 1, 1), marks('Fang Paint', 0, 0, 4, 3, 2, 1, 0, 6, 1, 1), marks('Vein', 6, 3, 4, 1, 1, 3, 2, 8, 2, 2), marks('Hollow Crown', 1, 0, 0, 4, 0, 1, 3, 4, 1, 0), marks('Chain', 4, 0, 5, 2, 3, 2, 1, 5, 3, 1), marks('Widow', 7, 3, 3, 3, 2, 0, 1, 3, 1, 1, 1), marks('Judge', 1, 2, 5, 4, 1, 2, 2, 7, 4, 0), marks('Riven Eye', 2, 3, 2, 0, 0, 2, 3, 1, 2, 1), marks('Ashen', 5, 2, 6, 5, 3, 1, 1, 8, 4, 2),
  marks('Sovereign', 1, 1, 1, 1, 2, 2, 1, 1, 1, 2, 1)];
const N = a => a.length;
/** [path, count, kind] – kind 'c' = colour index list. Drives UI, randomiser and validation at once. */
export const FIELDS = {
  h: [-2, 3], b: [-2, 3], face: N(FACES), eye: N(EYES), brow: N(BROWS), nose: N(NOSES), mouth: N(MOUTHS), expr: N(EXPRS), mark: N(MARKS), mark2: N(MARKS), bmark: N(BODYMARKS),
  hd: N(HAIR_STYLE), hf: N(HAIR_FRONT), hb: N(HAIR_BACK), hs: N(HAIR_SIDE), hx: N(HAIR_EXTRA), hg: N(HAIR_GRAD), hv: [-2, 3],
  top: N(TOPS), jk: N(JACKETS), pt: N(PANTS), sh: N(SHOES), gl: N(GLOVES), bl: N(BELTS), hat: N(HATS), fw: N(FACEWEAR), nk: N(NECK), bk: N(BACK), er: N(EARS),
  form: N(FORMS), ch: N(CHEADS), ce: N(CEYES), hn: N(HORNS), cm: N(CMASKS), cmo: N(CMOUTHS), tl: N(TAILS), sp: N(SPIKES), pat: N(PATTERNS), limbs: [0, 2], und: 2,
};
export const COLORS = ['skin', 'eyeC', 'eyeC2', 'markC', 'hairC', 'hairC2', 'topC', 'topC2', 'jkC', 'jkC2', 'ptC', 'shC', 'glC', 'blC', 'hatC', 'fwC', 'nkC', 'bkC', 'patC', 'glow'];
export const DEFAULT = {
  curse: 0, h: 0, b: 0, face: 0, eye: 0, brow: 1, nose: 1, mouth: 0, expr: 0, mark: 0, mark2: 0, bmark: 0, hd: 0, hf: 1, hb: 1, hs: 1, hx: 0, hg: 0, hv: 0, top: 1, jk: 0, pt: 0, sh: 1, gl: 0, bl: 0, hat: 0, fw: 0, nk: 0, bk: 0, er: 0,
  form: 0, ch: 0, ce: 0, hn: 0, cm: 0, cmo: 0, tl: 0, sp: 0, pat: 0, limbs: 0, und: 0,
  skin: '#f8d3b4', eyeC: '#22222a', eyeC2: '', markC: '#b03a34', hairC: '#17161d', hairC2: '#4460c0', topC: '#f1f1ee', topC2: '#b03a34', jkC: '#1c1e2b', jkC2: '#c7a040', ptC: '#2b2f45', shC: '#6b4a35', glC: '#1c1e2b', blC: '#6b4a35', hatC: '#b03a34', fwC: '#1c1e2b', nkC: '#b03a34', bkC: '#54407e', patC: '#40303f', glow: '',
};
export const mk = o => ({ ...DEFAULT, ...o });
export function randomAppearance(seed, curse = false, base = {}) {
  const r = seed instanceof Rng ? seed : new Rng(seed), i = k => { const f = FIELDS[k]; return Array.isArray(f) ? r.int(f[0], f[1]) : r.int(0, f - 1); };
  const a = { ...DEFAULT };
  for (const k of ['face', 'eye', 'brow', 'nose', 'mouth', 'hf', 'hb', 'hs', 'top', 'pt', 'sh']) a[k] = i(k);
  if (!curse && r.chance(.8)) a.hd = r.int(1, HAIR_STYLE.length - 1); a.h = r.int(-1, 2); a.b = r.pick([-1, 0, 0, 0, 1, 1, 2]); a.hv = r.int(-1, 1); a.top = Math.max(1, a.top); a.sh = Math.max(1, a.sh);
  if (r.chance(.65)) a.jk = i('jk'); if (r.chance(.2)) a.hx = i('hx'); if (r.chance(.25)) a.hg = i('hg'); if (r.chance(.18)) a.mark = i('mark'); if (r.chance(.12)) a.bmark = i('bmark');
  if (r.chance(.25)) a.gl = i('gl'); if (r.chance(.4)) a.bl = i('bl'); if (r.chance(.15)) a.hat = i('hat'); if (r.chance(.2)) a.fw = i('fw'); if (r.chance(.2)) a.nk = i('nk'); if (r.chance(.1)) a.bk = i('bk'); if (r.chance(.2)) a.er = i('er');
  a.skin = r.pick(SKINS); a.hairC = r.chance(.7) ? HAIR_COLORS[r.int(0, 6)] : r.pick(HAIR_COLORS); a.hairC2 = r.pick(HAIR_COLORS); a.eyeC = r.pick(EYE_COLORS); if (r.chance(.04)) a.eyeC2 = r.pick(EYE_COLORS);
  for (const k of ['topC', 'topC2', 'jkC', 'jkC2', 'ptC', 'shC', 'glC', 'blC', 'hatC', 'fwC', 'nkC', 'bkC', 'markC']) a[k] = r.pick(CLOTH);
  if (curse) {
    a.curse = 1; for (const k of ['form', 'ch', 'ce', 'hn', 'cmo', 'pat']) a[k] = i(k);
    if (r.chance(.35)) a.cm = i('cm'); if (r.chance(.5)) a.tl = i('tl'); if (r.chance(.5)) a.sp = i('sp'); a.limbs = r.pick([0, 0, 1, 1, 2]);
    a.skin = r.pick(CURSE_SKINS); a.patC = r.pick(CURSE_SKINS); a.eyeC = r.pick(['#e8d44a', '#c43f3f', '#d9dde8', '#64c4f0', '#e06a9a']); a.glow = r.chance(.3) ? r.pick(['#8a56c4', '#c43f3f', '#3fa08c', '#4460c0']) : '';
    if (r.chance(.7)) { a.hb = 21; a.hf = 0; a.hs = 0; a.hx = 0; } if (r.chance(.75)) { a.jk = 0; a.top = 0; a.hat = 0; a.fw = 0; a.nk = 0; a.bk = 0; } if (r.chance(.6)) { a.pt = 9; a.sh = 0; } a.gl = 0; a.h = r.int(-2, 2);
  }
  return { ...a, ...base };
}
const HEX = /^#[0-9a-f]{6}$/i;
export function sanitizeAppearance(x, curse) {
  const a = { ...DEFAULT, curse: curse ? 1 : 0 };
  for (const k in FIELDS) { const v = Number(x?.[k]); if (!Number.isFinite(v)) continue; const f = FIELDS[k]; a[k] = Array.isArray(f) ? clamp(Math.round(v), f[0], f[1]) : clamp(Math.round(v), 0, f - 1); }
  for (const k of COLORS) if (HEX.test(x?.[k] || '')) a[k] = x[k]; else if (x?.[k] === '' && (k === 'glow' || k === 'eyeC2')) a[k] = '';
  if (!curse) { for (const k of ['form', 'ch', 'ce', 'hn', 'cm', 'cmo', 'tl', 'sp', 'pat', 'limbs']) a[k] = 0; a.glow = ''; }
  return a;
}
/** Shape-only silhouettes a human can take, ignoring every colour. Deliberately conservative. */
export function countShapes() { return [HAIR_FRONT, HAIR_BACK, HAIR_SIDE, TOPS, JACKETS, PANTS, SHOES].reduce((n, l) => n * l.length, 1) * EYES.length; }

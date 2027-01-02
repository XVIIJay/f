// Everybody who walks the world is laid out the same way in memory. Whoever grows their fields one by one, in the order things happen to them, ends up
// with a layout of their own, and every loop over a crowd of such people runs several times slower. A field that is new and read for everybody
// every tick belongs in this list; one that is missing here still works. Nothing in it means anything: undefined is the same as never mentioned.
export class Being {
  constructor() {
    /* where they are is always a number with a fraction, and kept as one */ this.x = this.y = this.vx = this.vy = this.mx = this.my = this.stagger = .5;
    this.id = this.kind = this.zone = this.dir = this.face = this.r = this.st = this.hp = this.maxHp = this.faction = this.tier = this.lvl = this._k = this.act =
    this.alarmT = this.app = this.app0 = this.armor = this.ask = this.askFor = this.askTill = this.awed = this.bow = this.box = this.bump = this.calmT = this.carT =
    this.cds = this.channel = this.cmbBy = this.cmbId = this.combatT = this.cool = this.dash = this.dead = this.dodge = this.domIn = this.dotBy = this.downT =
    this.endBy = this.esc = this.evt = this.eyes = this.farT = this.fb = this.frT = this.goal = this.gone = this.goneBy = this.guard = this.half = this.heldBy =
    this.hsN = this.hsT = this.hurry = this.hurtT = this.hush = this.idle = this.ifr = this.kin = this.lastBy = this.lastByKind = this.leg = this.lockIm =
    this.loomed = this.met = this.moving = this.name = this.noBody = this.pA = this.pace = this.panic = this.pathT = this.phys = this.pinFree = this.pinned =
    this.pvx = this.pvy = this.rest = this.rip = this.route = this.routeTo = this.saidT = this.sens = this.slamT = this.speed = this.still = this.stk = this.stray =
    this.tech = this.thrown = this.thrownHit = this.trapped = this.turnT = this.uA = this.uneasy = this.untouch = this.vz = this.wA = this.wT = this.wallT =
    this.warp = this.wd = this.z = this.zTo = this.techDef = this.weapon = this.wcat = this.combo = this.lastAtk = this.comboT = this.runFor = this.dodgedT =
    this.pdT = this.guardAt = this.sgT = this.sg = this.hole = this.exposeT = this.sgLock = this.belly = this.fold = this.smart = this.flashy = this.ai = this.pose =
    this.skills = this.scale = this.ceWait = this.guardT = this.stm = this.barr = this.lost = this.stWait = this.rushG = this.stepN = this.stepTgt = this.stepT =
    this.face0 = this.dodgeQ = this.fistT = this.faceDps = this.immortal = this.styl = this.chase = this.finBy = this.armT = this.guardUntil = this.asked =
    this.hold = this.counterT = this.fin = this.fly = this.retchT = this.ambushT = this.sealIm = this.brutT = this.mags = this.sev = this.koT = this.face_ =
    this.sparkN = this.carry = this.joltC = this.splV = this.spl = this.flashT = this.sched = this.hostile = this.def = this.spots = this.duty = this.anchor =
    this.mob = this.boss = this.threat = this.telegraph = this.tgt = this.home = this.scared = this.alerted = this.elite = this.spawnSafe = this.skillMap =
    this.shakeT = this.send = this.path = this.mw = this.maxSt = this.maxCe = this.known = this.driver = this.dirty = this.d = this.ch = this.ce = this.body =
    this.blood = this.in = this.presses = this.hostSend = this.techNodeMods = this.reachK = this.heft = this.shown = this.huntedN = this._s = this._i = this.bank =
    this.relN = this.wipeT = this.wz = this.run = this.holdSkill = this.seq = this.lk = this.ax = this.aim = this.rawH = this.holdH = this.holdT = this.holdR =
    this.ay = this.sf = this.lag = this.prBy = this.pr = this.cameT = this.warp0 = this.denyT = this.lostWarn = this.flashPress = this.breathe = this.rushN =
    this.amp = this.simple = undefined;
    for (const k of ['_Z', '_W']) Object.defineProperty(this, k, { value: undefined, writable: true, configurable: true, enumerable: false });
  }
}
const WALKS = new Set(['p', 'c', 'm', 'n']);
/** Somebody new, from what is known about them. Anything that is not a person stays what it was. */
export const being = o => WALKS.has(o.kind) ? Object.assign(new Being(), o) : o;

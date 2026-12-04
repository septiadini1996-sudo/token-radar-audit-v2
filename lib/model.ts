// Token Radar — the audited edition. One snapshot in, one ranked board plus the evidence for it out.
//
// Two models, both fit from the snapshot's own figures and both graded out-of-sample inside this file.
// This edition adds one layer on top of the net edition's base, and changes nothing else: a TERM
// AUDIT, executed here at build time. Every candidate term of both models — the terms the previous
// edition carried, the terms it tested and rejected, two terms it never carried (chain diversity and
// TVL peer-percentile within category) and a noise control drawn from a hash of each protocol's slug —
// faces two held-out tests: leave-one-out over the fitting set, and an era walk-forward (fit on the
// older half of the fitting set, test on the newer half). A term is in the live model only if it
// improves BOTH tests; otherwise it is dropped and removed before the board is priced. The audit table
// is printed on the dashboard and in the dossier, and the headline numbers below are the audited
// model's own, recomputed after the audit — never the pre-audit numbers carried over.
//
// VALUE — what a launch would be worth. Fit on the 128 protocols that already trade and record both a
// TVL and a market cap: log10(mcap) = alpha + beta * log10(TVL), plus whichever further terms survive
// the audit (a category offset is the category's mean residual, shrunk toward zero by n/(n+4)).
//
// ODDS — whether a protocol records a token at all. A logistic regression over the whole 758-protocol
// universe (outcome: a token is recorded) on whichever of its candidate terms survive the audit (log
// TVL, age, chain count, 7-day change, the category's own token rate — shrunk toward the base rate and
// re-fit inside every evaluation fold — a penalty flag for the wrapped / staked / exchange product
// classes, TVL peer-percentile and the noise control). Graded by leave-one-out Brier score.
//
// THIS EDITION'S ONE CHANGE (radar-audit-2) — the age offset. The odds model reads age as
// ln(age + AGE_OFFSET_DAYS): the net edition and the first audited edition shipped the offset at 1
// (log1p); this edition ships 90. The move was not taken on the strength of another model's results:
// the candidate offsets were graded against the audited model itself — its live term set, its own
// fitting code — on three held-out tests (leave-one-out, 5x10-fold, and the era walk-forward), and 90
// improved all three, monotonically through 30. The full measured table stands in the README. The
// audit above re-runs on the moved feature and returns the same live term sets; the scores this build
// prints (LOO Brier 0.2006, era 0.2546) are the audited model's own at the new offset. Nothing else
// changes — not the value model, not the verdict lines, not the farm plans, not the ledger.
//
// VERDICTS — what a farm plan is worth, net. Each ranked row's verdict prices its own farm plan: the
// plan's expected take is the odds-weighted share of the implied launch (implied value x token odds x
// the priced share one small plan is priced against), and the verdict is struck on what is left after
// the plan's own costs — its gas, priced by the chain class it runs on, and a round-trip fee on the
// capital it commits — divided by the plan's active minutes. A row can no longer verdict Farm on
// implied value alone: a dear chain, a long plan or long odds against a token all pull it down.
//
// Every number the dashboard prints — beta, the LOO errors, the walk-forward splits, the Brier score,
// the ablation tables, the audit table, the verdict arithmetic — is computed here at run time from
// the snapshot, never written down by hand.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** Why the snapshot is not one this program can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** The snapshot out of a file's text, refused unless it is the shape this program scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

// ------------------------------------------------------------------ classification

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const PRODUCT_WORD = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_PREFIX = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];
/** Categories that are products of a token that already trades, never a launch of their own. */
const PRODUCT_CATEGORIES = ['CEX', 'Liquid Staking', 'Bridge', 'Canonical Bridge', 'Liquid Restaking', 'Restaked BTC'];

/**
 * Why a pre-token protocol is kept off the ranked board, or null when it is ranked. The six product
 * categories are labelled by their category; a name-marked product (a version marker, a whole word
 * wrapped / staked / staking, an exchange's name in front) is labelled by its Staking Pool category
 * when it has one and as wrapped/versioned otherwise.
 */
export function exclusionLabel(p: SnapshotProtocol): string | null {
  if (p.category !== null && PRODUCT_CATEGORIES.includes(p.category)) return p.category;
  const marked = VERSIONED.test(p.name) || PRODUCT_WORD.test(p.name) || EXCHANGE_PREFIX.some((e) => p.name.startsWith(e));
  if (marked) return p.category === 'Staking Pool' ? 'Staking Pool' : 'wrapped/versioned';
  return null;
}

/** The ledger: every protocol in the snapshot, accounted for exactly once. */
export interface Ledger {
  total: number;
  ranked: number;
  already_token: number;
  excluded: number;
  excluded_classes: { label: string; count: number }[];
}

export function buildLedger(snapshot: Snapshot): { ledger: Ledger; rankedProtocols: SnapshotProtocol[] } {
  const counts = new Map<string, number>();
  const rankedProtocols: SnapshotProtocol[] = [];
  let alreadyToken = 0;
  for (const p of snapshot.protocols) {
    if (!isPreToken(p)) {
      alreadyToken++;
      continue;
    }
    const label = exclusionLabel(p);
    if (label === null) rankedProtocols.push(p);
    else counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  const order = ['CEX', 'Liquid Staking', 'Bridge', 'Canonical Bridge', 'Liquid Restaking', 'Restaked BTC', 'Staking Pool', 'wrapped/versioned'];
  const excluded_classes = order.filter((l) => counts.has(l)).map((l) => ({ label: l, count: counts.get(l)! }));
  const excluded = excluded_classes.reduce((n, c) => n + c.count, 0);
  return {
    ledger: { total: snapshot.protocols.length, ranked: rankedProtocols.length, already_token: alreadyToken, excluded, excluded_classes },
    rankedProtocols,
  };
}

// ------------------------------------------------------------------ small numerics

function mean(v: number[]): number {
  return v.reduce((s, n) => s + n, 0) / v.length;
}

function median(v: number[]): number {
  const s = [...v].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

/** Solve A x = b for a small dense system by Gaussian elimination with partial pivoting. */
function solve(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]!]);
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(M[r]![col]!) > Math.abs(M[piv]![col]!)) piv = r;
    const tmp = M[col]!;
    M[col] = M[piv]!;
    M[piv] = tmp;
    const d = M[col]![col]!;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = M[r]![col]! / d;
      if (f === 0) continue;
      for (let c = col; c <= n; c++) M[r]![c]! -= f * M[col]![c]!;
    }
  }
  return M.map((row, i) => row[n]! / row[i]!);
}

/** Least squares for a design matrix given as columns: returns the coefficient vector. */
function leastSquares(cols: number[][], y: number[]): number[] {
  const p = cols.length;
  const A: number[][] = Array.from({ length: p }, () => new Array<number>(p).fill(0));
  const b = new Array<number>(p).fill(0);
  for (let i = 0; i < p; i++) {
    for (let j = i; j < p; j++) {
      let s = 0;
      for (let r = 0; r < y.length; r++) s += cols[i]![r]! * cols[j]![r]!;
      A[i]![j] = s;
      A[j]![i] = s;
    }
    let s = 0;
    for (let r = 0; r < y.length; r++) s += cols[i]![r]! * y[r]!;
    b[i] = s;
  }
  return solve(A, b);
}

// ------------------------------------------------------------------ the value model

/** The protocols the value model is fit on: already trading, with a TVL and a market cap to learn from. */
export function tradedComps(snapshot: Snapshot): SnapshotProtocol[] {
  return snapshot.protocols.filter((p) => !isPreToken(p) && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
}

const CLASS_PENALTY_CATEGORIES = new Set([...PRODUCT_CATEGORIES, 'Staking Pool']);

/** A fitted value model: mode 0 constant, 1 pooled line, 2 line + category offsets, 3 line + offsets + class penalty. */
export interface ValueModel {
  mode: number;
  constant: number;
  alpha: number;
  beta: number;
  penalty: number;
  offsets: Map<string, { offset: number; n: number }>;
}

/** Fit the value model on the comps at `idx` (indices into `comps`), at the given ablation mode. */
export function fitValue(comps: SnapshotProtocol[], idx: number[], mode: number): ValueModel {
  const xs = idx.map((i) => Math.log10(comps[i]!.tvl_usd));
  const ys = idx.map((i) => Math.log10(comps[i]!.mcap_usd!));
  if (mode === 0) return { mode, constant: mean(ys), alpha: 0, beta: 0, penalty: 0, offsets: new Map() };
  const cols: number[][] = [idx.map(() => 1), xs];
  if (mode === 3) cols.push(idx.map((i) => (CLASS_PENALTY_CATEGORIES.has(comps[i]!.category ?? '') ? 1 : 0)));
  const coef = leastSquares(cols, ys);
  const alpha = coef[0]!;
  const beta = coef[1]!;
  const penalty = mode === 3 ? coef[2]! : 0;
  const offsets = new Map<string, { offset: number; n: number }>();
  if (mode >= 2) {
    const byCat = new Map<string, number[]>();
    idx.forEach((ci, j) => {
      const pen = mode === 3 && CLASS_PENALTY_CATEGORIES.has(comps[ci]!.category ?? '') ? penalty : 0;
      const resid = ys[j]! - (alpha + beta * xs[j]! + pen);
      const cat = comps[ci]!.category;
      if (!byCat.has(cat as string)) byCat.set(cat as string, []);
      byCat.get(cat as string)!.push(resid);
    });
    for (const [cat, rs] of byCat) {
      const n = rs.length;
      offsets.set(cat, { offset: (mean(rs) * n) / (n + 4), n });
    }
  }
  return { mode, constant: 0, alpha, beta, penalty, offsets };
}

/** The model's log10 implied value for one protocol. */
export function predictValue(model: ValueModel, p: SnapshotProtocol): number {
  if (model.mode === 0) return model.constant;
  const pen = model.mode === 3 && CLASS_PENALTY_CATEGORIES.has(p.category ?? '') ? model.penalty : 0;
  const off = model.mode >= 2 ? (model.offsets.get(p.category as string)?.offset ?? 0) : 0;
  return model.alpha + model.beta * Math.log10(p.tvl_usd) + pen + off;
}

export interface ValueEval {
  loo: number;
  small_to_large: number;
  large_to_small: number;
}

/** Grade a value-model mode out of sample: leave-one-out plus both TVL walk-forward splits. */
export function evalValue(comps: SnapshotProtocol[], mode: number): ValueEval {
  const all = comps.map((_, i) => i);
  const errs: number[] = [];
  for (const i of all) {
    const m = fitValue(comps, all.filter((j) => j !== i), mode);
    errs.push(Math.abs(Math.log10(comps[i]!.mcap_usd!) - predictValue(m, comps[i]!)));
  }
  const xs = comps.map((p) => Math.log10(p.tvl_usd));
  const med = median(xs);
  const small = all.filter((i) => xs[i]! <= med);
  const large = all.filter((i) => xs[i]! > med);
  const testErr = (train: number[], test: number[]): number => {
    const m = fitValue(comps, train, mode);
    return median(test.map((i) => Math.abs(Math.log10(comps[i]!.mcap_usd!) - predictValue(m, comps[i]!))));
  };
  return { loo: median(errs), small_to_large: testErr(small, large), large_to_small: testErr(large, small) };
}

// ------------------------------------------------------------------ the odds model

/** One protocol's raw odds features, before fold scaling. */
interface OddsRow {
  y: number;
  raw: number[]; // log10 TVL, ln(age + AGE_OFFSET_DAYS), chain count, clipped 7d change / 100
  category: string | null;
  excluded: number;
}

/**
 * The age feature's offset, in days: the odds model reads a protocol's age as ln(age + this). The
 * net edition and the first audited edition shipped the offset at 1 (log1p). This edition sets it to
 * 90 — the single change from the audited edition, adopted only after it improved all three held-out
 * tests run against the audited model itself (leave-one-out Brier, 5x10-fold Brier, and the era
 * walk-forward Brier; the measured table stands in the build report and the README). The feature's
 * shape is unchanged — a log of age — only where its floor sits moves, so a young protocol's age is
 * no longer read as near-zero evidence.
 */
const AGE_OFFSET_DAYS = 90;

function oddsRows(snapshot: Snapshot): OddsRow[] {
  const ages = snapshot.protocols.map((p) => ageDays(snapshot.as_of, p.listed_at));
  const known = ages.filter((a): a is number => a !== null);
  const medAge = median(known);
  return snapshot.protocols.map((p, i) => ({
    y: isPreToken(p) ? 0 : 1,
    raw: [
      Math.log10(p.tvl_usd),
      Math.log((ages[i] ?? medAge) + AGE_OFFSET_DAYS),
      p.chains.length,
      Math.min(120, Math.max(-60, p.change_7d ?? 0)) / 100,
    ],
    category: p.category,
    excluded: exclusionLabel(p) !== null ? 1 : 0,
  }));
}

/** The design matrix for `rows` at `mode`, with scaling and category rates learned from `train` only. */
function oddsDesign(rows: OddsRow[], which: number[], train: number[], mode: number): number[][] {
  const cols: number[][] = [which.map(() => 1)];
  if (mode >= 1) {
    for (let f = 0; f < 4; f++) {
      const tv = train.map((i) => rows[i]!.raw[f]!);
      const mu = mean(tv);
      const sd = Math.sqrt(mean(tv.map((v) => (v - mu) * (v - mu)))) || 1;
      cols.push(which.map((i) => (rows[i]!.raw[f]! - mu) / sd));
    }
  }
  if (mode >= 2) {
    const global = mean(train.map((i) => rows[i]!.y));
    const byCat = new Map<string, number[]>();
    for (const i of train) {
      const k = rows[i]!.category as string;
      if (!byCat.has(k)) byCat.set(k, []);
      byCat.get(k)!.push(rows[i]!.y);
    }
    const rate = (cat: string | null): number => {
      const vs = byCat.get(cat as string);
      if (vs === undefined) return global;
      return (vs.reduce((s, n) => s + n, 0) + 8 * global) / (vs.length + 8);
    };
    cols.push(which.map((i) => rate(rows[i]!.category)));
  }
  if (mode >= 3) cols.push(which.map((i) => rows[i]!.excluded));
  return cols;
}

const sigmoid = (z: number): number => (z >= 0 ? 1 / (1 + Math.exp(-z)) : Math.exp(z) / (1 + Math.exp(z)));

/** Fit the logistic regression by Newton steps (IRLS), L2 = 1 on every weight but the intercept. */
export function fitLogit(cols: number[][], y: number[], start?: number[]): number[] {
  const p = cols.length;
  const n = y.length;
  let w = start !== undefined ? [...start] : new Array<number>(p).fill(0);
  for (let iter = 0; iter < 100; iter++) {
    const grad = new Array<number>(p).fill(0);
    const H: number[][] = Array.from({ length: p }, () => new Array<number>(p).fill(0));
    for (let r = 0; r < n; r++) {
      let z = 0;
      for (let i = 0; i < p; i++) z += cols[i]![r]! * w[i]!;
      const pr = sigmoid(z);
      const d = pr - y[r]!;
      const wgt = Math.max(pr * (1 - pr), 1e-9);
      for (let i = 0; i < p; i++) {
        grad[i]! += cols[i]![r]! * d;
        for (let j = i; j < p; j++) H[i]![j]! += cols[i]![r]! * cols[j]![r]! * wgt;
      }
    }
    for (let i = 0; i < p; i++) {
      for (let j = i; j < p; j++) H[j]![i] = H[i]![j]!;
      if (i > 0) {
        grad[i]! += w[i]!;
        H[i]![i]! += 1;
      }
    }
    const step = solve(H, grad);
    let biggest = 0;
    for (let i = 0; i < p; i++) {
      w[i]! -= step[i]!;
      biggest = Math.max(biggest, Math.abs(step[i]!));
    }
    if (biggest < 1e-10) break;
  }
  return w;
}

function logitPredict(cols: number[][], w: number[], r: number): number {
  let z = 0;
  for (let i = 0; i < cols.length; i++) z += cols[i]![r]! * w[i]!;
  return sigmoid(z);
}

/** The leave-one-out Brier score of an odds-model mode over the whole universe. */
export function evalOdds(rows: OddsRow[], mode: number): number {
  const all = rows.map((_, i) => i);
  if (mode === 0) {
    let sum = 0;
    for (const i of all) {
      const rest = all.filter((j) => j !== i);
      const p = mean(rest.map((j) => rows[j]!.y));
      sum += (rows[i]!.y - p) * (rows[i]!.y - p);
    }
    return sum / all.length;
  }
  const fullCols = oddsDesign(rows, all, all, mode);
  const wFull = fitLogit(fullCols, rows.map((r) => r.y));
  let sum = 0;
  for (const i of all) {
    const train = all.filter((j) => j !== i);
    const cols = oddsDesign(rows, train, train, mode);
    const w = fitLogit(cols, train.map((j) => rows[j]!.y), wFull);
    const one = oddsDesign(rows, [i], train, mode);
    const p = logitPredict(one, w, 0);
    sum += (rows[i]!.y - p) * (rows[i]!.y - p);
  }
  return sum / all.length;
}

// ------------------------------------------------------------------ the term audit
//
// The audit layer. Both models are re-fit here in a generalized form whose terms can be toggled one
// at a time, and every candidate term faces the same two held-out tests:
//
//   test 1 — leave-one-out over the fitting set (the 128 traded comps for value, the whole
//            758-protocol universe for odds), metric: median |log10 error| for value, Brier for odds;
//   test 2 — era walk-forward: fit on the older half of the fitting set, test on the newer half,
//            where a protocol's era is its listing age (the fitting set is split at its median age;
//            a protocol with no listing date takes the universe's median age — the same imputation
//            the odds features already use).
//
// delta = the metric WITHOUT the term minus the metric WITH it, so a positive delta means the term
// earns its place. A term is in the live model only if both of its deltas are positive. Terms are
// audited one at a time, in the printed order, each against the model the audit has built so far:
// a carried term that fails is removed before the next term is tested, a candidate that passes is
// added. The noise control — a deterministic pseudo-random number per protocol, an FNV-1a hash of a
// seeded slug string — is a candidate like any other; a gate that keeps it is a gate that keeps
// anything, so its row is the audit's own control experiment.

/** Extra per-protocol features the audit's candidate terms read, all derived from the snapshot alone. */
interface ProtocolFeatures {
  growth: number; // the 7-day change, clipped to [-60, +120] and scaled to a fraction, as the odds model reads it
  maturity: number; // log1p of the listing age in days, median-imputed where no date is recorded
  chains: number; // chain diversity: how many chains the protocol runs on
  percentile: number; // the protocol's TVL percentile among the snapshot's protocols in its category
  noise: number; // the noise control: a deterministic pseudo-random value in [0, 1) from the slug's hash
  penalty: number; // 1 for the product classes (the class penalty), else 0
}

/** FNV-1a over a string, as an unsigned 32-bit integer: the noise control's whole machinery. */
function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

/** Every protocol's audit features, computed once from the snapshot. */
function protocolFeatures(snapshot: Snapshot): ProtocolFeatures[] {
  const ages = snapshot.protocols.map((p) => ageDays(snapshot.as_of, p.listed_at));
  const known = ages.filter((a): a is number => a !== null);
  const medAge = median(known);
  const byCategory = new Map<string, number[]>();
  for (const p of snapshot.protocols) {
    const k = p.category ?? '';
    if (!byCategory.has(k)) byCategory.set(k, []);
    byCategory.get(k)!.push(p.tvl_usd);
  }
  return snapshot.protocols.map((p, i) => {
    const group = byCategory.get(p.category ?? '')!;
    let below = 0;
    for (const t of group) if (t < p.tvl_usd) below++;
    return {
      growth: Math.min(120, Math.max(-60, p.change_7d ?? 0)) / 100,
      maturity: Math.log1p(ages[i] ?? medAge),
      chains: p.chains.length,
      percentile: group.length <= 1 ? 0.5 : below / (group.length - 1),
      noise: fnv1a(`token-radar-audit-noise-v1:${p.slug}`) / 4294967296,
      penalty: CLASS_PENALTY_CATEGORIES.has(p.category ?? '') ? 1 : 0,
    };
  });
}

/** The fitting set's era split: indices of the older half and the newer half, split at the median age. */
function eraSplit(agesImputed: number[]): { older: number[]; newer: number[]; medianAge: number } {
  const med = median(agesImputed);
  const older: number[] = [];
  const newer: number[] = [];
  agesImputed.forEach((a, i) => (a > med ? older : newer).push(i));
  return { older, newer, medianAge: med };
}

// ---- the generalized value model: Net's two-stage fit with toggleable terms

export type ValueTerm = 'tvl' | 'offsets' | 'growth' | 'maturity' | 'penalty' | 'chains' | 'percentile' | 'noise';
const VALUE_LINEAR_TERMS: ValueTerm[] = ['tvl', 'growth', 'maturity', 'penalty', 'chains', 'percentile', 'noise'];
const VALUE_TERM_LABELS: Record<ValueTerm, string> = {
  tvl: 'β on log TVL',
  offsets: 'Category offsets',
  growth: 'Growth tilt (7d change)',
  maturity: 'Maturity tilt (log age)',
  penalty: 'Class penalty',
  chains: 'Chain diversity (chain count)',
  percentile: 'TVL peer-percentile in category',
  noise: 'Noise control (hash of slug)',
};
/** The audit's printed order for the value layer: the carried terms first, then the candidates. */
const VALUE_AUDIT_ORDER: ValueTerm[] = ['tvl', 'offsets', 'growth', 'maturity', 'penalty', 'chains', 'percentile', 'noise'];

export interface GValueModel {
  intercept: number;
  coef: Map<ValueTerm, number>;
  offsets: Map<string, { offset: number; n: number }>;
}

function valueFeature(term: ValueTerm, p: SnapshotProtocol, f: ProtocolFeatures): number {
  switch (term) {
    case 'tvl': return Math.log10(p.tvl_usd);
    case 'growth': return f.growth;
    case 'maturity': return f.maturity;
    case 'penalty': return f.penalty;
    case 'chains': return f.chains;
    case 'percentile': return f.percentile;
    case 'noise': return f.noise;
    default: return 0;
  }
}

/**
 * Fit the generalized value model on the comps at `idx` with the given live term set. With the set
 * {tvl, offsets} this is exactly the net edition's model: a least-squares line over the selected
 * columns, then — when the offsets term is live — each category's mean residual shrunk by n/(n+4).
 */
export function fitValueG(comps: SnapshotProtocol[], feats: Map<string, ProtocolFeatures>, idx: number[], terms: Set<ValueTerm>): GValueModel {
  const ys = idx.map((i) => Math.log10(comps[i]!.mcap_usd!));
  const lin = VALUE_LINEAR_TERMS.filter((t) => terms.has(t));
  const cols: number[][] = [idx.map(() => 1), ...lin.map((t) => idx.map((i) => valueFeature(t, comps[i]!, feats.get(comps[i]!.slug)!)))];
  const fitted = leastSquares(cols, ys);
  const coef = new Map<ValueTerm, number>();
  lin.forEach((t, j) => coef.set(t, fitted[j + 1]!));
  const intercept = fitted[0]!;
  const offsets = new Map<string, { offset: number; n: number }>();
  if (terms.has('offsets')) {
    const byCat = new Map<string, number[]>();
    idx.forEach((ci, j) => {
      let pred = intercept;
      for (const t of lin) pred += coef.get(t)! * valueFeature(t, comps[ci]!, feats.get(comps[ci]!.slug)!);
      const cat = comps[ci]!.category as string;
      if (!byCat.has(cat)) byCat.set(cat, []);
      byCat.get(cat)!.push(ys[j]! - pred);
    });
    for (const [cat, rs] of byCat) offsets.set(cat, { offset: (mean(rs) * rs.length) / (rs.length + 4), n: rs.length });
  }
  return { intercept, coef, offsets };
}

/** The generalized model's log10 implied value for one protocol under the given live term set. */
export function predictValueG(model: GValueModel, p: SnapshotProtocol, f: ProtocolFeatures, terms: Set<ValueTerm>): number {
  let v = model.intercept;
  for (const t of VALUE_LINEAR_TERMS) if (terms.has(t)) v += model.coef.get(t)! * valueFeature(t, p, f);
  if (terms.has('offsets')) v += model.offsets.get(p.category as string)?.offset ?? 0;
  return v;
}

export interface ValueGEval {
  loo: number;
  era: number;
  small_to_large: number;
  large_to_small: number;
}

/** Grade a generalized value term set out of sample: LOO, the era walk-forward, and both TVL splits. */
export function evalValueG(comps: SnapshotProtocol[], feats: Map<string, ProtocolFeatures>, agesImputed: number[], terms: Set<ValueTerm>): ValueGEval {
  const all = comps.map((_, i) => i);
  const errs: number[] = [];
  for (const i of all) {
    const m = fitValueG(comps, feats, all.filter((j) => j !== i), terms);
    errs.push(Math.abs(Math.log10(comps[i]!.mcap_usd!) - predictValueG(m, comps[i]!, feats.get(comps[i]!.slug)!, terms)));
  }
  const testErr = (train: number[], test: number[]): number => {
    const m = fitValueG(comps, feats, train, terms);
    return median(test.map((i) => Math.abs(Math.log10(comps[i]!.mcap_usd!) - predictValueG(m, comps[i]!, feats.get(comps[i]!.slug)!, terms))));
  };
  const split = eraSplit(agesImputed);
  const xs = comps.map((p) => Math.log10(p.tvl_usd));
  const med = median(xs);
  const small = all.filter((i) => xs[i]! <= med);
  const large = all.filter((i) => xs[i]! > med);
  return { loo: median(errs), era: testErr(split.older, split.newer), small_to_large: testErr(small, large), large_to_small: testErr(large, small) };
}

// ---- the generalized odds model: Net's logistic design with toggleable terms

export type OddsTerm = 'tvl' | 'age' | 'chains' | 'change' | 'catrate' | 'excluded' | 'percentile' | 'noise';
const ODDS_RAW_TERMS: OddsTerm[] = ['tvl', 'age', 'chains', 'change'];
const ODDS_TERM_LABELS: Record<OddsTerm, string> = {
  tvl: 'Log TVL',
  age: 'Log age',
  chains: 'Chain count',
  change: '7d change',
  catrate: 'Category token rate',
  excluded: 'Class penalty flag',
  percentile: 'TVL peer-percentile in category',
  noise: 'Noise control (hash of slug)',
};
/** The audit's printed order for the odds layer: the carried terms first, then the candidates. */
const ODDS_AUDIT_ORDER: OddsTerm[] = ['tvl', 'age', 'chains', 'change', 'catrate', 'excluded', 'percentile', 'noise'];

/** One protocol's audit odds row: Net's odds row plus the two candidate features. */
interface OddsRowG extends OddsRow {
  percentile: number;
  noise: number;
}

function oddsRowsG(snapshot: Snapshot, feats: ProtocolFeatures[]): OddsRowG[] {
  const base = oddsRows(snapshot);
  return base.map((r, i) => ({ ...r, percentile: feats[i]!.percentile, noise: feats[i]!.noise }));
}

/** The design matrix for `rows` at a live term set, with scaling and category rates learned from `train` only. */
function oddsDesignG(rows: OddsRowG[], which: number[], train: number[], terms: Set<OddsTerm>): number[][] {
  const cols: number[][] = [which.map(() => 1)];
  for (let f = 0; f < 4; f++) {
    if (!terms.has(ODDS_RAW_TERMS[f]!)) continue;
    const tv = train.map((i) => rows[i]!.raw[f]!);
    const mu = mean(tv);
    const sd = Math.sqrt(mean(tv.map((v) => (v - mu) * (v - mu)))) || 1;
    cols.push(which.map((i) => (rows[i]!.raw[f]! - mu) / sd));
  }
  if (terms.has('catrate')) {
    const global = mean(train.map((i) => rows[i]!.y));
    const byCat = new Map<string, number[]>();
    for (const i of train) {
      const k = rows[i]!.category as string;
      if (!byCat.has(k)) byCat.set(k, []);
      byCat.get(k)!.push(rows[i]!.y);
    }
    const rate = (cat: string | null): number => {
      const vs = byCat.get(cat as string);
      if (vs === undefined) return global;
      return (vs.reduce((s, n) => s + n, 0) + 8 * global) / (vs.length + 8);
    };
    cols.push(which.map((i) => rate(rows[i]!.category)));
  }
  if (terms.has('excluded')) cols.push(which.map((i) => rows[i]!.excluded));
  if (terms.has('percentile')) cols.push(which.map((i) => rows[i]!.percentile));
  if (terms.has('noise')) cols.push(which.map((i) => rows[i]!.noise));
  return cols;
}

/** The leave-one-out Brier score of a generalized odds term set over the whole universe. */
export function evalOddsG(rows: OddsRowG[], terms: Set<OddsTerm>): number {
  const all = rows.map((_, i) => i);
  const fullCols = oddsDesignG(rows, all, all, terms);
  const wFull = fitLogit(fullCols, rows.map((r) => r.y));
  let sum = 0;
  for (const i of all) {
    const train = all.filter((j) => j !== i);
    const cols = oddsDesignG(rows, train, train, terms);
    const w = fitLogit(cols, train.map((j) => rows[j]!.y), wFull);
    const one = oddsDesignG(rows, [i], train, terms);
    const p = logitPredict(one, w, 0);
    sum += (rows[i]!.y - p) * (rows[i]!.y - p);
  }
  return sum / all.length;
}

/** The era walk-forward Brier score of a generalized odds term set: fit on the older half, test on the newer. */
export function evalOddsEraG(rows: OddsRowG[], agesImputed: number[], terms: Set<OddsTerm>): number {
  const split = eraSplit(agesImputed);
  const cols = oddsDesignG(rows, split.older, split.older, terms);
  const w = fitLogit(cols, split.older.map((i) => rows[i]!.y));
  const testCols = oddsDesignG(rows, split.newer, split.older, terms);
  let sum = 0;
  split.newer.forEach((gi, j) => {
    const p = logitPredict(testCols, w, j);
    sum += (rows[gi]!.y - p) * (rows[gi]!.y - p);
  });
  return sum / split.newer.length;
}

// ---- the audit itself

interface AuditOutcome<T extends string> {
  rows: AuditTermRow[];
  final: Set<T>;
  before: { loo: number; era: number };
  after: { loo: number; era: number };
}

/**
 * Audit one layer's terms, one at a time in `order`, starting from the term set the previous edition
 * carried. Each term's two deltas compare the current live set with and without it; the term is in
 * the live set afterwards only if both deltas are positive, and the set the next term faces is the
 * set this term's verdict left behind.
 */
function runAudit<T extends string>(
  order: T[],
  labels: Record<T, string>,
  initial: Set<T>,
  loo: (s: Set<T>) => number,
  era: (s: Set<T>) => number,
): AuditOutcome<T> {
  let live = new Set(initial);
  let looLive = loo(live);
  let eraLive = era(live);
  const before = { loo: looLive, era: eraLive };
  const rows: AuditTermRow[] = [];
  for (const t of order) {
    const has = live.has(t);
    const toggled = new Set(live);
    if (has) toggled.delete(t);
    else toggled.add(t);
    const looT = loo(toggled);
    const eraT = era(toggled);
    const d_loo = has ? looT - looLive : looLive - looT;
    const d_era = has ? eraT - eraLive : eraLive - eraT;
    const keep = d_loo > 0 && d_era > 0;
    if (keep !== has) {
      live = toggled;
      looLive = looT;
      eraLive = eraT;
    }
    rows.push({ term: t, label: labels[t], was: has ? 'live' : 'candidate', d_loo, d_era, decision: keep ? 'KEEP' : 'DROP' });
  }
  return { rows, final: live, before, after: { loo: looLive, era: eraLive } };
}

const AUDIT_RULE =
  'Every term of both models — the terms the net edition carried, the ones it tested and rejected, two it never carried ' +
  '(chain diversity and TVL peer-percentile within category) and a noise control drawn from a hash of each protocol’s slug — ' +
  'faces two held-out tests: leave-one-out over the fitting set, and an era walk-forward that fits on the older half and tests ' +
  'on the newer. Δ = the error without the term minus the error with it; a term is in the live model only if BOTH Δs are ' +
  'positive, and is otherwise dropped and removed before the board is priced. Terms are audited one at a time, in the printed ' +
  'order, each against the model the audit has built so far. The noise control must come out dropped: a gate that keeps a ' +
  'hash of the slug keeps anything.';

// ------------------------------------------------------------------ farm plans and verdicts

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The economics of one row's farm plan: the verdict's whole arithmetic, from the plan's own figures. */
export interface PlanEconomics {
  capital_usd: number;
  gas_usd: number;
  fees_usd: number;
  active_minutes: number;
  hold_days: number;
  weeks: number;
  gross_usd: number;
  net_usd: number;
  net_per_hour: number;
  verdict: 'Farm' | 'Thin' | 'Skip';
}

/**
 * The share of a launch one small farmer's plan is priced against, printed on the page. The plan's
 * expected take is this share of the launch's value, weighted by the odds the launch happens at all:
 * expected = implied value x token odds x this share.
 */
export const FARM_PRICED_SHARE = 0.00001;
/** The round-trip fee on a plan's capital — the swaps and bridges in and back out — printed on the page. */
export const PLAN_FEE_RATE = 0.005;
/** The verdict lines, printed on the page: Farm at $25 of net per active hour, Thin at $5. */
export const FARM_LINE_PER_HOUR = 25;
export const THIN_LINE_PER_HOUR = 5;

/** A plan's gas prices in dollars, by the class of chain it runs on: Ethereum mainnet dearest, Solana cheapest. */
interface GasPrices {
  fund: number;
  action: number;
  weekly: number;
  claim: number;
}

function gasPricesFor(chain: string, capital: number): GasPrices {
  if (chain === 'Ethereum') return { fund: 6, action: 12, weekly: 4, claim: 3 };
  if (chain === 'Solana') return { fund: 1, action: 2, weekly: 1, claim: 1 };
  return { fund: 3, action: capital >= 150 ? 8 : 6, weekly: 2, claim: 1 };
}

function capitalFor(tvl: number): number {
  if (tvl >= 5_000_000_000) return 250;
  if (tvl >= 1_000_000_000) return 150;
  if (tvl >= 100_000_000) return 100;
  return 50;
}

function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** The category's one core action, in words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply $${capital} of USDC to ${name} on ${chain} and leave the position open`;
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm') || c.includes('farm')) return `Provide $${capital} of liquidity to ${name}'s deepest pool on ${chain} and leave the position open`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('options')) return `Deposit $${capital} of USDC as margin on ${name} and open one small hedged trade`;
  if (c.includes('prediction')) return `Fund $${capital} on ${name} and take one position in its most liquid market`;
  if (c.includes('curator') || c.includes('allocator') || c.includes('vault')) return `Deposit $${capital} into a ${name} vault on ${chain} and keep the vault shares`;
  if (c.includes('stable')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain} and hold it`;
  if (c.includes('rwa')) return `Mint $${capital} of ${name}'s yield asset on ${chain} and hold it`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy`;
  if (c.includes('staking') || c.includes('restak')) return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt token`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and leave the position open`;
}

/**
 * A protocol's farm plan and its economics: five steps, each an action with a cost and a time.
 * The verdict is net, struck from the plan itself: the expected take (implied value x token odds x
 * the priced share) less the plan's gas — priced by its chain's class — and the round-trip fee on
 * its capital, divided by the plan's active hours.
 */
export function farmPlan(p: SnapshotProtocol, age: number | null, implied: number, odds: number): { steps: FarmStep[]; econ: PlanEconomics } {
  const chain = chainOf(p);
  const capital = capitalFor(p.tvl_usd);
  const hold = holdDaysFor(age);
  const weeks = Math.ceil(hold / 7);
  const gasPrice = gasPricesFor(chain, capital);
  const fees = capital * PLAN_FEE_RATE;
  const steps: FarmStep[] = [
    {
      text: `Open a fresh wallet for ${p.name}, fund it on ${chain} and keep its seed phrase offline; use this wallet for nothing else`,
      cost: `about $${gasPrice.fund} of gas to fund`,
      time: '5 minutes',
    },
    {
      text: actionFor(p, capital, chain),
      cost: `$${capital} of capital, about $${gasPrice.action} of gas and a 0.5% round-trip fee ($${Number(fees.toFixed(2))}) on the capital`,
      time: '15 minutes to set up',
    },
    {
      text: `Repeat one qualifying action on ${p.name} every week — a deposit, a swap, a borrow or a vote — for ${weeks} weeks, so the wallet is active in more than one weekly snapshot`,
      cost: `about $${gasPrice.weekly} of gas a week, $${gasPrice.weekly * weeks} in all`,
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days and review it for 15 minutes each week; do not withdraw before the ${hold}-day mark`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days, with a 15-minute review each week`,
    },
    {
      text: `Before you withdraw, open ${p.name}'s own points or rewards page and claim only from the link it publishes; then write every transaction into a farm log`,
      cost: `about $${gasPrice.claim} of gas, and never pay anyone to claim for you`,
      time: '10 minutes',
    },
  ];
  const gas = gasPrice.fund + gasPrice.action + gasPrice.weekly * weeks + gasPrice.claim;
  const minutes = 5 + 15 + 25 * weeks + 10;
  const gross = implied * odds * FARM_PRICED_SHARE;
  const net = gross - gas - fees;
  const perHour = net / (minutes / 60);
  const verdict = perHour >= FARM_LINE_PER_HOUR ? 'Farm' : perHour >= THIN_LINE_PER_HOUR ? 'Thin' : 'Skip';
  return {
    steps,
    econ: {
      capital_usd: capital,
      gas_usd: gas,
      fees_usd: Math.round(fees * 100) / 100,
      active_minutes: minutes,
      hold_days: hold,
      weeks,
      gross_usd: Math.round(gross * 100) / 100,
      net_usd: Math.round(net * 100) / 100,
      net_per_hour: Math.round(perHour * 100) / 100,
      verdict,
    },
  };
}

// ------------------------------------------------------------------ the board and the evidence

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  model: {
    alpha_log10: number;
    beta_log10_tvl: number;
    category_offset: number;
    log10_implied: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** The dashboard's view of one board row: the board's figures plus odds, verdict and plan economics. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  watchlist: boolean;
  implied_value_usd: number;
  log10_implied: number;
  beta_term: number;
  category_offset: number;
  token_odds: number;
  verdict: 'Farm' | 'Thin' | 'Skip';
  net_per_hour: number;
  gross_usd: number;
  gas_usd: number;
  fees_usd: number;
  active_minutes: number;
  capital_usd: number;
  hold_days: number;
  farm_steps: string[];
}

/** One traded comp, shown against the model's fitted value for it: the model's report card. */
export interface CompRow {
  name: string;
  category: string | null;
  tvl_usd: number;
  mcap_usd: number;
  fitted_usd: number;
  log10_error: number;
}

/** One row of the term audit: a term, where it stood before the audit, its two held-out deltas, its fate. */
export interface AuditTermRow {
  term: string;
  label: string;
  was: 'live' | 'candidate';
  d_loo: number;
  d_era: number;
  decision: 'KEEP' | 'DROP';
}

/** The executed term audit: the rule, the era split as made, both layers' tables, before and after. */
export interface AuditData {
  rule: string;
  era_note: string;
  value: AuditTermRow[];
  odds: AuditTermRow[];
  value_before: { loo: number; era: number };
  value_after: { loo: number; era: number };
  odds_before: { brier: number; era: number };
  odds_after: { brier: number; era: number };
}

/** Everything the dashboard renders: the board, the evidence and the ledger, all computed here. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  ledger: Ledger;
  value: {
    fit_n: number;
    alpha: number;
    beta: number;
    loo: number;
    era: number;
    small_to_large: number;
    large_to_small: number;
    generic_rows: number;
    live_terms: string[];
    formula: string;
    ablation: { term: string; loo: number; small_to_large: number; large_to_small: number }[];
  };
  odds: {
    universe_n: number;
    base_rate: number;
    brier: number;
    era: number;
    live_terms: string[];
    ablation: { term: string; brier: number }[];
  };
  audit: AuditData;
  verdict_rule: string;
  verdict_counts: { Farm: number; Thin: number; Skip: number };
  comps: CompRow[];
  rows: RadarRow[];
  integrity: { board_sha256: string; dossier_sha256: string } | null;
}

const VALUE_TERMS = ['Base rate only', '+ β on log TVL', '+ Category offsets', '+ Class penalty'];
const ODDS_TERMS = ['Base rate only', '+ TVL, age, chains, 7d change', '+ Category token rate', '+ Class penalty'];

/** Build the board and every figure the dashboard shows, from the snapshot alone. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const { ledger, rankedProtocols } = buildLedger(snapshot);
  const comps = tradedComps(snapshot);
  const compIdx = comps.map((_, i) => i);

  // The audit's raw material: per-protocol features, and listing ages with the median imputation.
  const featList = protocolFeatures(snapshot);
  const feats = new Map(snapshot.protocols.map((p, i) => [p.slug, featList[i]!]));
  const rawAges = snapshot.protocols.map((p) => ageDays(snapshot.as_of, p.listed_at));
  const medAgeUniverse = median(rawAges.filter((a): a is number => a !== null));
  const universeAges = rawAges.map((a) => a ?? medAgeUniverse);
  const indexBySlug = new Map(snapshot.protocols.map((p, i) => [p.slug, i]));
  const compAges = comps.map((p) => universeAges[indexBySlug.get(p.slug)!]!);

  // The cumulative build-up tables, kept from the net edition: each model's terms added one at a time.
  const valueAblation = [0, 1, 2, 3].map((mode) => {
    const e = evalValue(comps, mode);
    return { term: VALUE_TERMS[mode]!, loo: e.loo, small_to_large: e.small_to_large, large_to_small: e.large_to_small };
  });
  const rows758 = oddsRows(snapshot);
  const oddsAblation = [0, 1, 2, 3].map((mode) => ({ term: ODDS_TERMS[mode]!, brier: evalOdds(rows758, mode) }));

  // THE AUDIT: every term of both models faces the two held-out tests, and the live term sets are
  // whatever survives. The value layer starts from the net edition's set {β, category offsets}; the
  // odds layer from its set {log TVL, log age, chain count, 7d change, category rate, class penalty}.
  const vAudit = runAudit(VALUE_AUDIT_ORDER, VALUE_TERM_LABELS, new Set<ValueTerm>(['tvl', 'offsets']),
    (s) => evalValueG(comps, feats, compAges, s).loo,
    (s) => evalValueG(comps, feats, compAges, s).era);
  const rowsG = oddsRowsG(snapshot, featList);
  const oAudit = runAudit(ODDS_AUDIT_ORDER, ODDS_TERM_LABELS, new Set<OddsTerm>(['tvl', 'age', 'chains', 'change', 'catrate', 'excluded']),
    (s) => evalOddsG(rowsG, s),
    (s) => evalOddsEraG(rowsG, universeAges, s));

  // The live models: the audited term sets, fit on the full fitting sets.
  const full = fitValueG(comps, feats, compIdx, vAudit.final);
  const vFinalEval = evalValueG(comps, feats, compAges, vAudit.final);
  const beta = full.coef.get('tvl') ?? 0;

  // Token odds for every protocol, from the audited odds model fit on the whole universe.
  const allIdx = rowsG.map((_, i) => i);
  const oddsCols = oddsDesignG(rowsG, allIdx, allIdx, oAudit.final);
  const wOdds = fitLogit(oddsCols, rowsG.map((r) => r.y));
  const oddsBySlug = new Map<string, number>();
  snapshot.protocols.forEach((p, i) => oddsBySlug.set(p.slug, logitPredict(oddsCols, wOdds, i)));

  const watch = new Set(snapshot.watchlist);
  const scored = rankedProtocols.map((p) => {
    const age = ageDays(snapshot.as_of, p.listed_at);
    const logImp = predictValueG(full, p, feats.get(p.slug)!, vAudit.final);
    const implied = Math.max(1, Math.round(10 ** logImp));
    const { steps, econ } = farmPlan(p, age, implied, oddsBySlug.get(p.slug) ?? 0);
    return { p, age, logImp, implied, steps, econ };
  });
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));

  const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;
  const board: BoardRow[] = scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token',
    age_days: s.age,
    implied_value_usd: s.implied,
    model: {
      alpha_log10: round4(full.intercept),
      beta_log10_tvl: round4(beta),
      category_offset: round4(full.offsets.get(s.p.category as string)?.offset ?? 0),
      log10_implied: round4(s.logImp),
      age_days: s.age,
    },
    farm_steps: s.steps.map(stepText),
  }));

  const verdict_counts = { Farm: 0, Thin: 0, Skip: 0 };
  const rows: RadarRow[] = scored.map((s, i) => {
    verdict_counts[s.econ.verdict]++;
    return {
      rank: i + 1,
      slug: s.p.slug,
      name: s.p.name,
      category: s.p.category,
      chains: s.p.chains,
      tvl_usd: s.p.tvl_usd,
      change_7d: s.p.change_7d,
      listed_at: s.p.listed_at,
      age_days: s.age,
      watchlist: watch.has(s.p.slug),
      implied_value_usd: s.implied,
      log10_implied: round4(s.logImp),
      beta_term: round4(beta * Math.log10(s.p.tvl_usd)),
      category_offset: round4(full.offsets.get(s.p.category as string)?.offset ?? 0),
      token_odds: Math.round((oddsBySlug.get(s.p.slug) ?? 0) * 1000) / 1000,
      verdict: s.econ.verdict,
      net_per_hour: s.econ.net_per_hour,
      gross_usd: s.econ.gross_usd,
      gas_usd: s.econ.gas_usd,
      fees_usd: s.econ.fees_usd,
      active_minutes: s.econ.active_minutes,
      capital_usd: s.econ.capital_usd,
      hold_days: s.econ.hold_days,
      farm_steps: s.steps.map(stepText),
    };
  });

  const generic = scored.filter((s) => !full.offsets.has(s.p.category as string)).length;
  const compRows: CompRow[] = [...comps]
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0))
    .slice(0, 24)
    .map((p) => {
      const fitted = 10 ** predictValueG(full, p, feats.get(p.slug)!, vAudit.final);
      return {
        name: p.name,
        category: p.category,
        tvl_usd: p.tvl_usd,
        mcap_usd: p.mcap_usd!,
        fitted_usd: Math.round(fitted),
        log10_error: round4(Math.log10(p.mcap_usd!) - Math.log10(fitted)),
      };
    });

  const FORMULA_FEATURES: Record<ValueTerm, string> = {
    tvl: 'log10 TVL', growth: '7d change', maturity: 'log age', penalty: 'class penalty',
    chains: 'chain count', percentile: 'TVL percentile in category', noise: 'noise control', offsets: '',
  };
  let formula = `log10 market cap = ${full.intercept.toFixed(4)}`;
  for (const t of VALUE_LINEAR_TERMS) {
    if (!vAudit.final.has(t)) continue;
    const c = full.coef.get(t)!;
    formula += ` ${c < 0 ? '-' : '+'} ${Math.abs(c).toFixed(4)} x ${FORMULA_FEATURES[t]}`;
  }
  if (vAudit.final.has('offsets')) formula += ' + category offset (mean residual x n/(n+4))';

  const vSplit = eraSplit(compAges);
  const oSplit = eraSplit(universeAges);
  const eraNote =
    `Era split at the fitting set’s median listing age — value: median ${Math.round(vSplit.medianAge)} days, fit on the ${vSplit.older.length} older comps, ` +
    `tested on the ${vSplit.newer.length} newer; odds: median ${Math.round(oSplit.medianAge)} days, fit on ${oSplit.older.length} of the ${rows758.length}, tested on ${oSplit.newer.length}. ` +
    `A protocol with no listing date takes the snapshot’s median age (${Math.round(medAgeUniverse)} days) — the imputation the odds features already use.`;

  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: 'radar-audit-2',
    ledger,
    value: {
      fit_n: comps.length,
      alpha: round4(full.intercept),
      beta: round4(beta),
      loo: vFinalEval.loo,
      era: vFinalEval.era,
      small_to_large: vFinalEval.small_to_large,
      large_to_small: vFinalEval.large_to_small,
      generic_rows: generic,
      live_terms: VALUE_AUDIT_ORDER.filter((t) => vAudit.final.has(t)).map((t) => VALUE_TERM_LABELS[t]),
      formula,
      ablation: valueAblation,
    },
    odds: {
      universe_n: rows758.length,
      base_rate: Math.round(mean(rows758.map((r) => r.y)) * 10000) / 10000,
      brier: oAudit.after.loo,
      era: oAudit.after.era,
      live_terms: ODDS_AUDIT_ORDER.filter((t) => oAudit.final.has(t)).map((t) => ODDS_TERM_LABELS[t]),
      ablation: oddsAblation,
    },
    audit: {
      rule: AUDIT_RULE,
      era_note: eraNote,
      value: vAudit.rows,
      odds: oAudit.rows,
      value_before: vAudit.before,
      value_after: vAudit.after,
      odds_before: { brier: oAudit.before.loo, era: oAudit.before.era },
      odds_after: { brier: oAudit.after.loo, era: oAudit.after.era },
    },
    verdict_rule:
      'Verdict from each row’s own farm plan, priced net: expected = token odds × 0.001% of implied value (the share of a launch one small plan is priced against); ' +
      'net = expected − the plan’s gas, priced by its chain’s class (Ethereum dearest, Solana cheapest) − a 0.5% round-trip fee on the plan’s capital; ' +
      'net/hour divides by the plan’s active minutes (setup, weekly actions and reviews, claim). Farm ≥ $25/h, Thin ≥ $5/h, else Skip.',
    verdict_counts,
    comps: compRows,
    rows,
    integrity: null,
  };
  return { board, radar };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}

/**
 * The term audit as plain text, written by main.ts into the output dashboard as audit.md so the full
 * table — every term, both held-out deltas, every verdict — stands in the dossier's text, not only
 * behind the page's rendering of it. Every figure in it is the audit's own computed output.
 */
export function auditMarkdown(radar: RadarData): string {
  const f = (n: number): string => (n > 0 ? '+' : '') + n.toFixed(4);
  const table = (rows: AuditTermRow[], metric: string): string => {
    const lines = [
      `| Term | Stood as | Δ test 1 — LOO ${metric} | Δ test 2 — era walk-forward | Verdict |`,
      '| --- | --- | --- | --- | --- |',
    ];
    for (const r of rows) lines.push(`| ${r.label} | ${r.was === 'live' ? 'carried by the net edition' : 'candidate'} | ${f(r.d_loo)} | ${f(r.d_era)} | ${r.decision} |`);
    return lines.join('\n');
  };
  const kept = (rows: AuditTermRow[]): string => rows.filter((r) => r.decision === 'KEEP').map((r) => r.label).join(' · ') || 'none';
  const dropped = (rows: AuditTermRow[]): string => rows.filter((r) => r.decision === 'DROP').map((r) => r.label).join(' · ') || 'none';
  return [
    '# The term audit — every term kept or dropped on two held-out tests',
    '',
    radar.audit.rule,
    '',
    radar.audit.era_note,
    '',
    '## Value model — what a launch would be worth (fitting set: the traded comps)',
    '',
    table(radar.audit.value, 'median |log10 error|'),
    '',
    `Before the audit (the net edition's model): LOO ${radar.audit.value_before.loo.toFixed(4)} · era ${radar.audit.value_before.era.toFixed(4)}. ` +
      `After the audit: LOO ${radar.audit.value_after.loo.toFixed(4)} · era ${radar.audit.value_after.era.toFixed(4)}. ` +
      `Live terms: ${kept(radar.audit.value)}. Dropped: ${dropped(radar.audit.value)}. ` +
      `The live model: log10 market cap = ${radar.value.alpha.toFixed(4)} + ${radar.value.beta.toFixed(4)} × log10 TVL` +
      (radar.value.live_terms.length > 1 ? ` + ${radar.value.live_terms.filter((t) => t !== 'β on log TVL').join(' + ')}` : '') +
      `. ${radar.value.generic_rows} of ${radar.ledger.ranked} board rows are priced by the pooled line alone.`,
    '',
    '## Token-odds model — whether a protocol records a token (fitting set: the whole snapshot)',
    '',
    table(radar.audit.odds, 'Brier'),
    '',
    `Before the audit (the net edition's model): LOO Brier ${radar.audit.odds_before.brier.toFixed(4)} · era Brier ${radar.audit.odds_before.era.toFixed(4)}. ` +
      `After the audit: LOO Brier ${radar.audit.odds_after.brier.toFixed(4)} · era Brier ${radar.audit.odds_after.era.toFixed(4)}. ` +
      `Live terms: ${kept(radar.audit.odds)}. Dropped: ${dropped(radar.audit.odds)}.`,
    '',
    `Verdicts, struck from each row's own farm plan exactly as the net edition struck them (Farm at $25 of net per active hour, Thin at $5): ` +
      `Farm ${radar.verdict_counts.Farm} · Thin ${radar.verdict_counts.Thin} · Skip ${radar.verdict_counts.Skip}. ` +
      `The ledger stands as it stood: ${radar.ledger.total} = ${radar.ledger.ranked} ranked + ${radar.ledger.already_token} already token + ${radar.ledger.excluded} excluded by class.`,
    '',
  ].join('\n');
}

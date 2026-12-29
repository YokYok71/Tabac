// bowlEstimate.ts — pure bowl-weight estimation.
//
// Estimates the tobacco weight for one bowl from the PIPE's chamber size +
// shape and the TOBACCO's cut. The chamber is approximated as a cylinder,
// trimmed by a per-shape taper factor (conical bowls hold less);
// the cut sets a typical packed density (g/cm³). Because the cut lives on the
// tobacco (not the pipe), this only resolves at SESSION time — SessionFormView
// + TastingView call estimateSessionWeight when a pipe AND/OR tobacco is
// picked. Pure, no React, so it's unit-testable and shared by both entry points.
//
// Density table: a single effective value per cut (not "brim-full") so the
// estimate lands near real bowl weights (a medium 19×40 mm bowl ≈ 11 cm³ →
// Ribbon ~2.5 g, Flake ~2.8 g, Rope ~4.1 g). Flakes are rubbed out before
// packing, so Flake/Sliced share Broken Flake's density (0.25), NOT a
// pressed-block value; Cube Cut packs airy (0.21, below Ribbon). Both
// calibrated against real per-bowl weights (a density research pass). Keyed by
// the canonical CUTS
// values in constants.ts; unknown cut / "Autre" / no cut → DEFAULT_CUT_DENSITY.

// LABEL-CONTRACT:start bowl-weight-estimate — see scripts/label-contracts.json
export var CUT_DENSITY: Record<string, number> = {
  "Loose Cut": 0.20,
  "Cube Cut": 0.21,
  // « ribbon avec de petits morceaux » (ribbon with small pieces) — it is
  // ribbon, just coarser, hence the same value as Ribbon. Placed by reasoning
  // from the trade's definitions, not calibrated on real weighings like the
  // rest of the table: it replaces a mapping to Loose Cut (0.20), so the
  // difference for the affected entries stays minimal.
  "Coarse Cut": 0.22,
  "Ribbon": 0.22,
  "Rough Cut": 0.23,
  "Shag": 0.24,
  "Broken Flake": 0.25,
  "Flake": 0.25,
  "Sliced": 0.25,
  "Ready Rubbed": 0.26,
  "Crumble Cake": 0.28,
  "Coins": 0.30,
  "Curly Cut": 0.30,
  "Pressed": 0.30,
  "Plug": 0.30,
  "Rope": 0.36,
  "Twist": 0.36,
};
export var DEFAULT_CUT_DENSITY = 0.25; // "Autre" / unknown / no cut yet
var GRAMS_PER_OZ = 28.3495;

// Plausible pipe chamber ranges (mm) — outside these, PipeFormView shows an
// advisory warning (a mis-entered dimension, e.g. cm typed as mm, would blow
// up the session weight estimate). Generous bounds so unusual-but-real pipes
// don't false-warn.
export var CHAMBER_DIAMETER_MIN = 8, CHAMBER_DIAMETER_MAX = 40;
export var CHAMBER_DEPTH_MIN = 12, CHAMBER_DEPTH_MAX = 90;

// THE CHAMBER FOLLOWS THE LENGTH UNIT — the user's decision, 29 Dec 2026.
//
// The two chamber fields were ALWAYS millimetres: the form label hard-coded
// "(mm)", the fiche printed " mm", and the functions below read the stored
// number as mm whatever « Unité de longueur » said. The pipe's LENGTH, three
// lines above them in the same form, followed the setting. An audit of the
// code against CLAUDE.md #17 listed the difference and the user ruled that the
// code was wrong. So a chamber dimension is now, like the length, a number in
// the user's length unit: labelled with it, estimated from it, written by the
// AI in it, exported under it.
//
// Stored values are NOT converted when the unit changes (#17: the unit is a
// label for the user's own numbers), and the ranges and the volume formula
// stay in millimetres here — `chamberToMm` is the one place the unit meets
// the number.
var MM_PER_INCH = 25.4;

/** A stored chamber dimension, in millimetres. NaN when it is not a positive
 *  number.
 *
 *  `range` (the field's plausible [min, max] in mm) makes the ESTIMATE survive
 *  a number typed under the OTHER unit, which happens two ways: a pipe entered
 *  before this change by someone whose unit is inches (the label said "(mm)",
 *  so they typed 19), and anyone who flips the setting afterwards, since
 *  stored values are never converted. Read literally, 19 "inches" is a 48 cm
 *  chamber and a bowl of several kilograms prefilled into the session form;
 *  0.75 "mm" is a bowl of 0 g, and a zero weight greys the session's Save and
 *  the tasting's Ignite with nothing saying why — a defect this app has
 *  already had once.
 *
 *  The two unit ranges do not overlap (diameter: 8–40 mm against 0.31–1.57 in;
 *  depth: 12–90 mm against 0.47–3.54 in), so the number itself says which unit
 *  it was typed in: under inches, a value at or above the millimetre minimum
 *  is millimetres; under millimetres, a value at or below the inch maximum is
 *  inches. Anything else is taken in the current unit.
 *
 *  The form's warning does NOT pass `range`: it judges the number against the
 *  unit on its label, which is what tells the user to retype it. */
function chamberToMm(v: any, lengthUnit: string | undefined, range?: [number, number]): number {
  var n = parseFloat(String(v));
  if (!(n > 0)) return NaN;
  if (lengthUnit === "in") {
    if (range && n >= range[0]) return n;
    return n * MM_PER_INCH;
  }
  if (range && n <= range[1] / MM_PER_INCH) return n * MM_PER_INCH;
  return n;
}

/** The plausible ranges in the user's length unit, for the form's warning.
 *  Inches are rounded to 2 decimals (8–40 mm reads 0.31–1.57 in). */
export function chamberRanges(lengthUnit?: string): { dmin: number; dmax: number; hmin: number; hmax: number } {
  var conv = function (mm: number) { return lengthUnit === "in" ? Math.round((mm / MM_PER_INCH) * 100) / 100 : mm; };
  return {
    dmin: conv(CHAMBER_DIAMETER_MIN), dmax: conv(CHAMBER_DIAMETER_MAX),
    hmin: conv(CHAMBER_DEPTH_MIN), hmax: conv(CHAMBER_DEPTH_MAX),
  };
}

/** Per-field plausibility of the chamber dimensions, given in the user's
 *  length unit. An empty / non-positive value is "ok" (no warning — the field
 *  is simply unset); only a positive value OUTSIDE the range flags. */
export function chamberDimsPlausible(diameter: any, depth: any, lengthUnit?: string): { diameterOk: boolean; depthOk: boolean } {
  var d = chamberToMm(diameter, lengthUnit);
  var h = chamberToMm(depth, lengthUnit);
  return {
    diameterOk: !(d > 0) || (d >= CHAMBER_DIAMETER_MIN && d <= CHAMBER_DIAMETER_MAX),
    depthOk: !(h > 0) || (h >= CHAMBER_DEPTH_MIN && h <= CHAMBER_DEPTH_MAX),
  };
}

/** Chamber volume in cm³ (cylinder) from diameter + depth in the user's
 *  length unit. null when either dimension is missing / non-positive /
 *  unparseable. */
export function chamberVolumeCm3(diameter: any, depth: any, lengthUnit?: string): number | null {
  var d = chamberToMm(diameter, lengthUnit, [CHAMBER_DIAMETER_MIN, CHAMBER_DIAMETER_MAX]);
  var h = chamberToMm(depth, lengthUnit, [CHAMBER_DEPTH_MIN, CHAMBER_DEPTH_MAX]);
  if (!(d > 0) || !(h > 0)) return null;
  return (Math.PI * (d / 2) * (d / 2) * h) / 1000;
}

// Chamber-taper factor by pipe shape. Most chambers are near-
// cylindrical (1.0). Two conical tiers, verified against pipe-shape references
// (Pipedia / smokingpipes / Peterson pipe notes):
//   - MILD twin-cone (Bulldog family) → 0.90
//   - STRONG flare  (Dublin family)   → 0.80
// Keyed by the canonical SHAPES value; anything unlisted / empty → 1.0.
// Densities are unchanged (calibrated for a straight wall); this only trims
// the cylinder volume for conical bowls. Churchwarden / Calabash / Hawkbill
// are STRAIGHT (defined by stem/shank or a rounded — not tapered — chamber).
export var CONICAL_SHAPE_FACTOR_MILD = 0.90;
export var CONICAL_SHAPE_FACTOR_STRONG = 0.80;
// The bulldog / rhodesian FAMILY variants added with the pipe-shape
// chart share the same mild twin-cone chamber, so they get the MILD factor
// (confirmed by a shape-reference research pass). Every other new shape stays
// 1.0 — they're defined by a stem/shank feature or a freehand/novelty exterior,
// not a chamber that narrows toward the heel. NOTE: Volcano is deliberately NOT
// conical here — it's the INVERSE of a Dublin (wide/flat heel tapering UP to a
// narrow rim), so its chamber doesn't narrow toward the heel; 0.80 would
// under-estimate its capacity, hence 1.0.
export var CONICAL_SHAPES_MILD = ["Bulldog", "Bullmoose", "Rhodesian", "Bullcap", "Bent Bulldog", "Straight Rhodesian"];
export var CONICAL_SHAPES_STRONG = [
  "Acorn", "Cutty", "Dublin", "Horn", "Pear", "Pickaxe", "Tulipe", "Woodstock", "Zulu",
];
export function shapeVolumeFactor(shape?: string): number {
  if (!shape) return 1;
  if (CONICAL_SHAPES_STRONG.indexOf(shape) >= 0) return CONICAL_SHAPE_FACTOR_STRONG;
  if (CONICAL_SHAPES_MILD.indexOf(shape) >= 0) return CONICAL_SHAPE_FACTOR_MILD;
  return 1;
}

/** Estimated bowl weight in GRAMS = cylinder volume × shape factor × cut
 *  density. null when the pipe has no usable chamber dimensions. */
export function estimateBowlWeightG(diameter: any, depth: any, cut?: string, shape?: string, lengthUnit?: string): number | null {
  var vol = chamberVolumeCm3(diameter, depth, lengthUnit);
  if (vol == null) return null;
  // Own-property check so a poisoned cut like "constructor"
  // or "toString" resolves an inherited function (→ NaN weight) instead of a
  // density. Normal paths canonicalise `cut` to the enum or "Autre"; this is
  // defence-in-depth against a forged import.
  var density = (cut && Object.prototype.hasOwnProperty.call(CUT_DENSITY, cut) && CUT_DENSITY[cut] != null)
    ? CUT_DENSITY[cut] : DEFAULT_CUT_DENSITY;
  return vol * shapeVolumeFactor(shape) * density;
}

// LABEL-CONTRACT:end bowl-weight-estimate

/** The default session weight (as a string, in the user's weightUnit) when a
 *  pipe is picked. Uses the chamber-size × cut-density estimate when the pipe
 *  carries usable chamber dimensions; otherwise falls back to the global
 *  sessDefaultWeight setting (then a unit-aware 3 g / 0.1 oz). Rounded to 1
 *  decimal in grams, 2 in oz. */
export function estimateSessionWeight(
  pipe: any, tobacco: any, sessDefaultWeight: any, weightUnit?: string, lengthUnit?: string,
): string {
  var grams = pipe ? estimateBowlWeightG(pipe.chamberDiameter, pipe.chamberDepth, tobacco ? tobacco.cut : "", pipe.shape, lengthUnit) : null;
  if (grams == null) {
    return sessDefaultWeight || (weightUnit === "oz" ? "0.1" : "3");
  }
  if (weightUnit === "oz") {
    return String(Math.round((grams / GRAMS_PER_OZ) * 100) / 100);
  }
  return String(Math.round(grams * 10) / 10);
}

// Two defects found by fuzzing a stored cellar (security audit, 24 Dec 2026).
// Both came through an imported backup or a cloud restore, and both survived
// every later launch because migrateData did not repair them.
//
// (1) AN ID PAST 2^53 HAS NO SUCCESSOR. `"nxT": 9007199254740993` — or one row
//     carrying such an id — left the counter on 2^53, where `n + 1 === n`:
//     every tobacco added afterwards received the same id, and editing one
//     overwrote the others.
//
// (2) AN OBJECT IN A FIELD THAT IS RENDERED crashes the screen that renders it,
//     for ever: « Objects are not valid as a React child », and the only error
//     boundary wraps the whole app. The coercion lists in migrateData named
//     some fields and missed others.
//
// The second block DERIVES its fields from the blank templates, so a scalar
// field added to a template and forgotten in migrateData fails here.

import { describe, it, expect } from "vitest";
import { migrateData, dedupeIds, bumpCounterPastMaxId, MAX_ENTITY_ID } from "../utils";
import { BT, BL, BP, BA, BJ, BW } from "../constants";

// Past 2^53, where `n + 1 === n`. Written as arithmetic: a literal this size
// cannot be represented and the linter rightly refuses it.
const UNSAFE = Math.pow(2, 53) + 2;
// What `1e999` in a JSON file becomes once parsed.
const INFINITE: number = JSON.parse("1e999");

function cellar(over: any = {}): any {
  return Object.assign({
    tobaccos: [], wishlist: [], pipes: [], accessories: [], sessions: [],
    nxT: 1, nxW: 1, nxP: 1, nxA: 1, nxJ: 1,
  }, over);
}

describe("an id counter always has a successor", () => {
  const COUNTERS = ["nxT", "nxW", "nxP", "nxA", "nxJ"];

  for (const key of COUNTERS) {
    it(`${key}: a counter past 2^53 restarts instead of sticking`, () => {
      const out = migrateData(cellar({ [key]: UNSAFE }));
      expect(out[key]).toBe(1);
      expect(out[key] + 1).not.toBe(out[key]);
    });
  }

  it("the counter restarts ABOVE the ids actually present", () => {
    const out = migrateData(cellar({
      nxT: UNSAFE,
      tobaccos: [Object.assign({}, BT, { id: 7, name: "A", brand: "B" })],
    }));
    expect(out.nxT).toBe(8);
  });

  it("a row whose id is past the bound is re-stamped, and the counter stays usable", () => {
    const out = migrateData(cellar({
      tobaccos: [
        Object.assign({}, BT, { id: 3, name: "Kept", brand: "B" }),
        Object.assign({}, BT, { id: UNSAFE, name: "Huge", brand: "B" }),
        Object.assign({}, BT, { id: String(UNSAFE), name: "Huge string", brand: "B" }),
        Object.assign({}, BT, { id: INFINITE, name: "Infinite", brand: "B" }),
      ],
    }));
    const ids = out.tobaccos.map((t: any) => t.id);
    expect(ids[0]).toBe(3);
    expect(new Set(ids).size).toBe(4);
    for (const id of ids) expect(id).toBeLessThanOrEqual(MAX_ENTITY_ID);
    expect(out.nxT).toBeLessThanOrEqual(MAX_ENTITY_ID);
    expect(out.nxT + 1).toBeGreaterThan(out.nxT);
    expect(ids).not.toContain(out.nxT);
  });

  it("two rows added after such an import get two different ids", () => {
    // What the stores do: `id: data.nxT`, then `nxT: data.nxT + 1`.
    const out = migrateData(cellar({ nxT: UNSAFE, tobaccos: [Object.assign({}, BT, { id: 1, name: "A", brand: "B" })] }));
    const first = out.nxT;
    const second = first + 1;
    expect(second).not.toBe(first);
  });

  it("an ordinary id is not touched: a counter, and a millisecond timestamp", () => {
    const now = Date.now();
    const rows = [{ id: 12 }, { id: now }];
    const next = dedupeIds(rows, 1);
    expect(rows.map((r) => r.id)).toEqual([12, now]);
    expect(next).toBe(now + 1);
    expect(bumpCounterPastMaxId(1, [{ id: 41 }])).toBe(42);
    expect(now).toBeLessThan(MAX_ENTITY_ID);
  });

  it("bumpCounterPastMaxId ignores an id past the bound", () => {
    expect(bumpCounterPastMaxId(1, [{ id: 5 }, { id: UNSAFE }])).toBe(6);
  });
});

// What a hand-edited or forged file can put where a scalar is expected.
const HOSTILE: Array<[string, any]> = [
  ["an object", { a: 1 }],
  ["an empty object", {}],
  ["an array of objects", [{}]],
];

type Kind = "tobaccos" | "lots" | "pipes" | "accessories" | "sessions" | "wishlist";

// Structured by design, each with its own sanitiser — not scalars.
const STRUCTURED: Record<Kind, string[]> = {
  tobaccos: ["lots", "tags"],
  lots: [],
  pipes: ["photos", "maintenance", "tags"],
  accessories: ["tags"],
  sessions: ["aromas"],
  wishlist: [],
};

const TEMPLATES: Array<[Kind, Record<string, any>]> = [
  ["tobaccos", BT], ["lots", BL], ["pipes", BP], ["accessories", BA], ["sessions", BJ], ["wishlist", BW],
];

/** Migrate a cellar holding one row of `kind` with `field` set to `value`,
 *  and hand that row back. */
function migrateRow(kind: Kind, field: string, value: any): any {
  const base: any = cellar();
  if (kind === "lots") {
    const lot = Object.assign({}, BL, { id: 1700000000000, [field]: value });
    base.tobaccos = [Object.assign({}, BT, { id: 1, name: "N", brand: "B", lots: [lot] })];
    return migrateData(base).tobaccos[0].lots[0];
  }
  const tpl = TEMPLATES.find((x) => x[0] === kind)![1];
  base[kind] = [Object.assign({}, tpl, { id: 1, name: "N", brand: "B", [field]: value })];
  return migrateData(base)[kind][0];
}

describe("no scalar field of a template keeps an object after migrateData", () => {
  let checked = 0;
  for (const [kind, tpl] of TEMPLATES) {
    for (const field of Object.keys(tpl)) {
      if (STRUCTURED[kind].indexOf(field) >= 0) continue;
      checked++;
      for (const [label, value] of HOSTILE) {
        it(`${kind}.${field}: ${label} does not survive`, () => {
          const row = migrateRow(kind, field, value);
          const got = row[field];
          expect(got === null || typeof got !== "object").toBe(true);
          // A field that defaults to a string comes back a string, a number a number.
          const dflt = (tpl as any)[field];
          if (typeof dflt === "string") expect(typeof got).toBe("string");
          if (typeof dflt === "number") expect(typeof got).toBe("number");
        });
      }
    }
  }
  it("the derivation is not vacuous", () => {
    expect(checked).toBeGreaterThan(60);
  });
});

describe("rendered fields that no template carries", () => {
  for (const [label, value] of HOSTILE) {
    for (const field of ["time", "locationName", "locationCity", "locationCountry"]) {
      it(`sessions.${field}: ${label} becomes a string`, () => {
        expect(typeof migrateRow("sessions", field, value)[field]).toBe("string");
      });
    }

    for (const snap of ["tobaccoSnapshot", "pipeSnapshot"]) {
      for (const field of ["brand", "name", "imageUrl"]) {
        it(`sessions.${snap}.${field}: ${label} becomes a string`, () => {
          // The entity is gone (id 99 exists nowhere): the journal renders the snapshot.
          const out = migrateData(cellar({
            sessions: [Object.assign({}, BJ, {
              id: 1, date: "2026-01-02", tobaccoId: 99, pipeId: 99,
              [snap]: { brand: "B", name: "N", [field]: value },
            })],
          }));
          expect(typeof out.sessions[0][snap][field]).toBe("string");
        });
      }
    }

    for (const field of ["date", "notes"]) {
      it(`pipes.maintenance.${field}: ${label} becomes a string`, () => {
        const out = migrateData(cellar({
          pipes: [Object.assign({}, BP, {
            id: 1, name: "N", brand: "B",
            maintenance: [{ id: 1700000000000, date: "2026-01-02", kind: "light", tasks: [], notes: "", [field]: value }],
          })],
        }));
        expect(typeof out.pipes[0].maintenance[0][field]).toBe("string");
      });
    }
  }

  it("a snapshot that is not an object is dropped", () => {
    for (const bad of ["x", 5, [1], true]) {
      const out = migrateData(cellar({
        sessions: [Object.assign({}, BJ, { id: 1, date: "2026-01-02", tobaccoId: 99, pipeId: 99, tobaccoSnapshot: bad })],
      }));
      expect(out.sessions[0].tobaccoSnapshot).toBeUndefined();
    }
  });
});

describe("well-formed data is left alone", () => {
  it("a 0-5 scale in range keeps its exact value, half steps included", () => {
    const row = migrateRow("tobaccos", "force", 2.5);
    expect(row.force).toBe(2.5);
    expect(migrateRow("tobaccos", "taste", 4).taste).toBe(4);
    expect(migrateRow("wishlist", "roomNote", 0).roomNote).toBe(0);
  });

  it("a scale out of range is clamped, an unreadable one reads as not rated", () => {
    expect(migrateRow("tobaccos", "force", INFINITE).force).toBe(5);
    expect(migrateRow("tobaccos", "force", -3).force).toBe(0);
    expect(migrateRow("tobaccos", "force", "abc").force).toBe(0);
    expect(migrateRow("tobaccos", "force", "4").force).toBe(4);
  });

  it("the strings added to the lists pass through unchanged", () => {
    expect(migrateRow("sessions", "time", "21:30").time).toBe("21:30");
    expect(migrateRow("lots", "storageLocation", "Armoire A").storageLocation).toBe("Armoire A");
    expect(migrateRow("lots", "sellerUrl", "https://example.test/x").sellerUrl).toBe("https://example.test/x");
    expect(migrateRow("sessions", "locationCity", "Lyon").locationCity).toBe("Lyon");
  });

  it("a session's references keep their type", () => {
    expect(migrateRow("sessions", "tobaccoId", 12).tobaccoId).toBe(12);
    expect(migrateRow("sessions", "lotId", "1700000000000").lotId).toBe("1700000000000");
  });
});

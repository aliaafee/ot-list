import { describe, expect, it } from "vitest";

import { fakeApp, FakeRecord } from "./fake-app.js";
import { BadRequestError, loadHook } from "./load-hook.js";

/**
 * syncCodes writes a booking's codes and a performed procedure's codes with
 * the same rules into different tables (specs/encounters/plan.md, "Coding the
 * performed procedure"). These tests pin the parts that differ - table and
 * owner field - and that the booking wrapper still writes what it always did.
 */

// `new Record(collection)` in the hook: the fake app's collection is its name.
class Record extends FakeRecord {
    constructor(collection) {
        super(collection);
    }
}

const { syncCodes, syncProcedureCodes } = loadHook("procedure-codes.js", {
    Record,
});

const CONCEPTS = {
    "NSX-00000": new FakeRecord("procedureConcepts", "c0", {
        conceptId: "NSX-00000",
        preferredTerm: "Uncoded",
        catalogueRelease: "v2026.2",
        levelKind: "",
    }),
    "NSX-00042": new FakeRecord("procedureConcepts", "c42", {
        conceptId: "NSX-00042",
        preferredTerm: "Anterior cervical discectomy and fusion",
        catalogueRelease: "v2026.2",
        levelKind: "spinal",
    }),
};

const LEVELS = {
    "C5-C6": new FakeRecord("spinalLevels", "l56", {
        code: "C5-C6",
        kind: "spinal",
        ordinal: 12,
    }),
    "C4-C5": new FakeRecord("spinalLevels", "l45", {
        code: "C4-C5",
        kind: "spinal",
        ordinal: 10,
    }),
};

/** The fake app, plus the lookups and delete that syncCodes uses. */
function appWith(existing = {}) {
    const app = fakeApp(existing);
    const deleted = [];
    return {
        ...app,
        deleted,
        delete: (record) => deleted.push(record),
        findFirstRecordByData: (_collection, _field, conceptId) => {
            if (!CONCEPTS[conceptId]) throw new Error("not found");
            return CONCEPTS[conceptId];
        },
        findFirstRecordByFilter: (_collection, _filter, { code }) => {
            if (!LEVELS[code]) throw new Error("not found");
            return LEVELS[code];
        },
    };
}

const encounter = new FakeRecord("encounters", "enc1");
const booking = new FakeRecord("bookedProcedures", "book1");

describe("syncCodes", () => {
    it("writes into the table and owner field it is given", () => {
        const app = appWith();
        syncCodes(
            app,
            {
                collection: "procedureEncounterCodes",
                ownerField: "encounter",
                owner: encounter,
            },
            [{ conceptId: "NSX-00042", laterality: "left" }],
        );

        expect(app.saved).toHaveLength(1);
        const [row] = app.saved;
        expect(row.collection).toBe("procedureEncounterCodes");
        expect(row.get("encounter")).toBe("enc1");
        expect(row.get("procedure")).toBeUndefined();
        expect(row.get("laterality")).toBe("left");
    });

    it("replaces the owner's existing rows", () => {
        const app = appWith({
            procedureEncounterCodes: [["old1", { encounter: "enc1" }]],
        });
        syncCodes(
            app,
            {
                collection: "procedureEncounterCodes",
                ownerField: "encounter",
                owner: encounter,
            },
            [],
        );

        expect(app.deleted.map((r) => r.id)).toEqual(["old1"]);
        expect(app.saved).toHaveLength(0);
    });

    it("snapshots the term, release and levels in cranio-caudal order (§6)", () => {
        const app = appWith();
        syncCodes(
            app,
            {
                collection: "procedureEncounterCodes",
                ownerField: "encounter",
                owner: encounter,
            },
            [{ conceptId: "NSX-00042", spinalLevels: ["C5-C6", "C4-C5"] }],
        );

        const [row] = app.saved;
        expect(row.get("displayTerm")).toBe(
            "Anterior cervical discectomy and fusion",
        );
        expect(row.get("catalogueRelease")).toBe("v2026.2");
        expect(row.get("spinalLevelsSnapshot")).toBe("C4-C5, C5-C6");
    });

    it("an uncoded procedure keeps its free text as the display term", () => {
        const app = appWith();
        syncCodes(
            app,
            {
                collection: "procedureEncounterCodes",
                ownerField: "encounter",
                owner: encounter,
            },
            [{ conceptId: "NSX-00000", freeText: "Revision of shunt valve" }],
        );

        expect(app.saved[0].get("displayTerm")).toBe("Revision of shunt valve");
    });

    it("refuses an unknown concept rather than dropping the code", () => {
        const target = {
            collection: "procedureEncounterCodes",
            ownerField: "encounter",
            owner: encounter,
        };
        expect(() =>
            syncCodes(appWith(), target, [{ conceptId: "NSX-99999" }]),
        ).toThrow(BadRequestError);
    });

    it("refuses codes that are not a list", () => {
        const target = {
            collection: "procedureEncounterCodes",
            ownerField: "encounter",
            owner: encounter,
        };
        expect(() => syncCodes(appWith(), target, null)).toThrow(
            BadRequestError,
        );
    });
});

describe("syncProcedureCodes", () => {
    it("still writes a booking's codes to bookedProcedureCodes.procedure", () => {
        const app = appWith();
        syncProcedureCodes(app, booking, [{ conceptId: "NSX-00042" }]);

        const [row] = app.saved;
        expect(row.collection).toBe("bookedProcedureCodes");
        expect(row.get("procedure")).toBe("book1");
        expect(row.get("encounter")).toBeUndefined();
    });
});

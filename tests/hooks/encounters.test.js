import { describe, expect, it } from "vitest";

import { loadHook } from "./load-hook.js";

/**
 * The encounter rules (specs/encounters/plan.md, "Validation"). The rules
 * read a registry, so most tests use a small one built here: a change to the
 * real registry cannot change what they assert. The last block checks the
 * real registry against the naming and parent conventions.
 */

const {
    ENCOUNTER_TYPES,
    encounterExpand,
    validateEncounter,
    validateMarkInError,
    validateProcedureDetail,
} = loadHook("encounters.js");

const TYPES = {
    admission: {
        detail: "admissionEncounters",
        fields: ["ward"],
        parents: [],
        timing: "period",
        withinParent: false,
        onePerPatientOpen: true,
        codes: null,
    },
    outpatient: {
        detail: "outpatientEncounters",
        fields: ["visitType"],
        parents: [],
        timing: "period",
        withinParent: false,
        onePerPatientOpen: false,
        codes: null,
    },
    procedure: {
        detail: "procedureEncounters",
        fields: ["bookedProcedure", "incisionTime", "closureTime"],
        parents: ["admission", "outpatient"],
        timing: "period",
        withinParent: true,
        onePerPatientOpen: false,
        codes: "procedureEncounterCodes",
        validateDetail: validateProcedureDetail,
    },
    note: {
        detail: null,
        fields: [],
        parents: ["admission", "procedure"],
        timing: "instant",
        withinParent: false,
        onePerPatientOpen: false,
        codes: null,
    },
};

const T = (hhmm, day = "10") => `2026-12-${day} ${hhmm}:00.000Z`;

const admission = {
    id: "adm1",
    patient: "p1",
    type: "admission",
    parent: "",
    startedAt: T("08:00"),
    endedAt: "",
    enteredInError: false,
};

const procedure = (over = {}) => ({
    patient: "p1",
    type: "procedure",
    parent: "adm1",
    startedAt: T("10:00"),
    endedAt: T("12:00"),
    ...over,
});

const check = (encounter, context = {}) =>
    validateEncounter(TYPES, encounter, context);

describe("validateEncounter: basics", () => {
    it("accepts a valid top-level admission", () => {
        expect(check({ ...admission, id: undefined })).toEqual([]);
    });

    it("refuses an unknown type", () => {
        expect(check({ ...admission, type: "x" })).toEqual([
            "Unknown encounter type: x",
        ]);
    });

    it("requires a patient and a start time", () => {
        const errors = check({ ...admission, patient: "", startedAt: "" });
        expect(errors).toContain("patient is required");
        expect(errors).toContain("startedAt is required");
    });

    it("refuses a time that is not a time", () => {
        expect(check({ ...admission, startedAt: "soon" })).toContain(
            "startedAt is not a valid time",
        );
    });

    it("a period cannot end before it starts", () => {
        expect(
            check({ ...admission, startedAt: T("08:00"), endedAt: T("07:00") }),
        ).toContain("endedAt cannot be before startedAt");
    });

    it("an instant type has no end time", () => {
        const note = {
            patient: "p1",
            type: "note",
            parent: "adm1",
            startedAt: T("09:00"),
            endedAt: T("09:30"),
        };
        expect(check(note, { parent: admission })).toContain(
            "A note encounter has no end time",
        );
    });

    it("refuses detail fields the type does not have", () => {
        expect(
            check(admission, { detail: { ward: "3B", findings: "x" } }),
        ).toContain("Unknown field for admission: findings");
    });

    it("refuses codes on a type that is not coded", () => {
        expect(check(admission, { hasCodes: true })).toContain(
            "A admission encounter is not coded",
        );
    });
});

describe("validateEncounter: fixed fields", () => {
    it("type, patient and parent cannot change", () => {
        const existing = procedure({ id: "pr1" });
        const errors = check(
            { ...existing, patient: "p2", parent: "adm2" },
            { existing, parent: { ...admission, id: "adm2", patient: "p2" } },
        );
        expect(errors).toContain("patient cannot be changed");
        expect(errors).toContain("parent cannot be changed");
    });
});

describe("validateEncounter: nesting", () => {
    it("a top-level type cannot have a parent", () => {
        expect(check({ ...admission, parent: "x" })).toContain(
            "A admission encounter cannot have a parent",
        );
    });

    it("a procedure must have a parent", () => {
        expect(check(procedure({ parent: "" }))).toContain(
            "A procedure encounter must be under one of: admission, outpatient",
        );
    });

    it("a procedure under a missing parent is refused", () => {
        expect(check(procedure(), { parent: null })).toContain(
            "The parent encounter does not exist",
        );
    });

    it("a procedure under a type the registry does not allow is refused", () => {
        const parentNote = { ...admission, type: "note" };
        expect(check(procedure(), { parent: parentNote })).toContain(
            "A procedure encounter cannot be under a note encounter",
        );
    });

    it("a parent of a different patient is refused", () => {
        expect(
            check(procedure(), { parent: { ...admission, patient: "p2" } }),
        ).toContain("The parent encounter is for a different patient");
    });

    it("a child under a parent in error is refused", () => {
        expect(
            check(procedure(), {
                parent: { ...admission, enteredInError: true },
            }),
        ).toContain("The parent encounter is marked entered in error");
    });

    it("a procedure under an outpatient day case is allowed", () => {
        const dayCase = { ...admission, type: "outpatient" };
        expect(check(procedure(), { parent: dayCase })).toEqual([]);
    });
});

describe("validateEncounter: a child lies within its parent", () => {
    it("cannot start before its parent started", () => {
        expect(
            check(procedure({ startedAt: T("07:00") }), { parent: admission }),
        ).toContain("It cannot start before its admission started");
    });

    it("cannot end after a closed parent ended", () => {
        const closed = { ...admission, endedAt: T("11:00") };
        expect(check(procedure(), { parent: closed })).toContain(
            "It cannot end after its admission ended",
        );
    });

    it("a procedure under a closed admission is allowed if its times fit", () => {
        const discharged = { ...admission, endedAt: T("18:00", "12") };
        expect(check(procedure(), { parent: discharged })).toEqual([]);
    });

    it("a type without withinParent may fall outside its parent", () => {
        const discharged = { ...admission, endedAt: T("18:00") };
        const lateNote = {
            patient: "p1",
            type: "note",
            parent: "adm1",
            startedAt: T("09:00", "14"),
            endedAt: "",
        };
        expect(check(lateNote, { parent: discharged })).toEqual([]);
    });
});

describe("validateEncounter: a parent cannot close before its children", () => {
    const child = procedure({ id: "pr1" });

    it("a discharge before the operation ended is refused", () => {
        expect(
            check({ ...admission, endedAt: T("11:00") }, { children: [child] }),
        ).toContain("A procedure in it ends after it would end");
    });

    it("cannot close while a child is still open", () => {
        const open = procedure({ id: "pr1", endedAt: "" });
        expect(
            check({ ...admission, endedAt: T("18:00") }, { children: [open] }),
        ).toContain("It cannot end while a procedure in it is still open");
    });

    it("cannot move its start after a child's start", () => {
        expect(
            check(
                { ...admission, startedAt: T("11:00") },
                { children: [child] },
            ),
        ).toContain("A procedure in it starts before it would start");
    });

    it("children marked in error do not hold it open", () => {
        const mistaken = procedure({ id: "pr1", enteredInError: true });
        expect(
            check(
                { ...admission, endedAt: T("09:00") },
                { children: [mistaken] },
            ),
        ).toEqual([]);
    });

    it("children of types without withinParent do not constrain it", () => {
        const note = {
            id: "n1",
            type: "note",
            startedAt: T("09:00", "14"),
            endedAt: "",
        };
        expect(
            check({ ...admission, endedAt: T("18:00") }, { children: [note] }),
        ).toEqual([]);
    });
});

describe("validateEncounter: one open admission per patient", () => {
    it("a second open admission is refused", () => {
        expect(check(admission, { openOfSameType: 1 })).toContain(
            "The patient already has an open admission",
        );
    });

    it("a closed admission may be recorded alongside an open one", () => {
        expect(
            check({ ...admission, endedAt: T("18:00") }, { openOfSameType: 1 }),
        ).toEqual([]);
    });

    it("the limit applies only to types that ask for it", () => {
        const dayCase = { ...admission, type: "outpatient" };
        expect(check(dayCase, { openOfSameType: 3 })).toEqual([]);
    });
});

describe("procedure times (plan, Time)", () => {
    const detail = (incisionTime, closureTime) => ({
        incisionTime,
        closureTime,
    });
    const run = (d) => check(procedure(), { parent: admission, detail: d });

    it("into the room, incision, closure, out is accepted", () => {
        expect(run(detail(T("10:30"), T("11:30")))).toEqual([]);
    });

    it("a procedure with neither incision nor closure is allowed", () => {
        expect(run(detail("", ""))).toEqual([]);
    });

    it("an incision before the patient entered the room is refused", () => {
        expect(run(detail(T("09:30"), ""))).toContain(
            "The incision cannot be before the patient entered the room",
        );
    });

    it("a closure after the patient left the room is refused", () => {
        expect(run(detail(T("10:30"), T("12:30")))).toContain(
            "Closure cannot be after the patient left the room",
        );
    });

    it("closure cannot come before the incision", () => {
        expect(run(detail(T("11:30"), T("10:30")))).toContain(
            "Closure cannot be before the incision",
        );
    });

    it("a closure time without an incision time is refused", () => {
        expect(run(detail("", T("11:30")))).toContain(
            "closureTime cannot be set without incisionTime",
        );
    });

    it("times are checked against an open procedure's start only", () => {
        expect(
            check(procedure({ endedAt: "" }), {
                parent: admission,
                detail: detail(T("10:30"), T("11:30")),
            }),
        ).toEqual([]);
    });
});

describe("the booking link", () => {
    const run = (context) =>
        check(procedure(), {
            parent: admission,
            detail: { bookedProcedure: "b1" },
            ...context,
        });

    it("a booking of the same patient, not yet recorded, is accepted", () => {
        expect(
            run({ booking: { patient: "p1" }, otherEncountersForBooking: 0 }),
        ).toEqual([]);
    });

    it("a booking of another patient is refused", () => {
        expect(
            run({ booking: { patient: "p2" }, otherEncountersForBooking: 0 }),
        ).toContain("The linked booking is for a different patient");
    });

    it("a booking already recorded by a live encounter is refused", () => {
        expect(
            run({ booking: { patient: "p1" }, otherEncountersForBooking: 1 }),
        ).toContain(
            "Another procedure encounter is already linked to this booking",
        );
    });

    it("a missing booking is refused", () => {
        expect(run({ booking: null })).toContain(
            "The linked booking does not exist",
        );
    });
});

describe("validateMarkInError", () => {
    it("needs a reason", () => {
        expect(
            validateMarkInError(admission, { reason: "  ", liveChildren: 0 }),
        ).toEqual(["A reason is required"]);
    });

    it("refuses while live children remain: they are marked first", () => {
        expect(
            validateMarkInError(admission, {
                reason: "Wrong patient",
                liveChildren: 1,
            }),
        ).toEqual(["Mark the encounters inside it as entered in error first"]);
    });

    it("refuses an encounter already marked", () => {
        expect(
            validateMarkInError(
                { ...admission, enteredInError: true },
                { reason: "x", liveChildren: 0 },
            ),
        ).toContain("The encounter is already marked entered in error");
    });

    it("accepts a reason with no live children", () => {
        expect(
            validateMarkInError(admission, {
                reason: "Recorded under the wrong admission",
                liveChildren: 0,
            }),
        ).toEqual([]);
    });
});

describe("the real registry", () => {
    const names = Object.keys(ENCOUNTER_TYPES);

    it("every allowed parent is a known type", () => {
        names.forEach((name) => {
            ENCOUNTER_TYPES[name].parents.forEach((parent) => {
                expect(names).toContain(parent);
            });
        });
    });

    it("detail and codes tables are named after the type", () => {
        names.forEach((name) => {
            const { detail, codes } = ENCOUNTER_TYPES[name];
            if (detail) expect(detail).toBe(`${name}Encounters`);
            if (codes) expect(codes).toBe(`${name}EncounterCodes`);
        });
    });

    it("every type has a timing and a field list", () => {
        names.forEach((name) => {
            const type = ENCOUNTER_TYPES[name];
            expect(["period", "instant"]).toContain(type.timing);
            expect(Array.isArray(type.fields)).toBe(true);
        });
    });

    it("the expand reaches every detail table and codes table", () => {
        const expand = encounterExpand().split(",");
        names.forEach((name) => {
            const { detail, codes } = ENCOUNTER_TYPES[name];
            if (detail) expect(expand).toContain(`${detail}_via_encounter`);
            if (codes) {
                expect(expand).toContain(`${codes}_via_encounter.concept`);
            }
        });
    });
});

describe("the admitted bed on bookings (README, Beds on the OT list)", () => {
    const { bedLabel, bedWindow } = loadHook("encounters.js");

    it("shows ward and bed together, or whichever is given", () => {
        expect(bedLabel("3B", "12")).toBe("3B / 12");
        expect(bedLabel("", "12")).toBe("12");
        expect(bedLabel("ICU", " ")).toBe("ICU");
        expect(bedLabel("", "")).toBe("");
    });

    it("reaches bookings from the admission date while it is open", () => {
        expect(bedWindow("2026-12-10", "", "2026-12-08")).toEqual({
            from: "2026-12-10",
            to: null,
        });
    });

    it("never rewrites a past day's booking", () => {
        expect(bedWindow("2026-12-01", "", "2026-12-08")).toEqual({
            from: "2026-12-08",
            to: null,
        });
    });

    it("stops at the discharge date", () => {
        expect(bedWindow("2026-12-01", "2026-12-12", "2026-12-08")).toEqual({
            from: "2026-12-08",
            to: "2026-12-12",
        });
    });

    it("a discharge before today reaches no booking", () => {
        expect(bedWindow("2026-12-01", "2026-12-05", "2026-12-08")).toBeNull();
    });
});

describe("where a recorded operation goes", () => {
    const { chooseOperationParent } = loadHook("encounters.js");
    const enc = (id, type, startedAt) => ({ id, type, startedAt });

    it("under the patient's open admission", () => {
        expect(
            chooseOperationParent([
                enc("d1", "outpatient", T("07:00")),
                enc("a1", "admission", T("06:00")),
            ]).id,
        ).toBe("a1");
    });

    it("else under the latest open day case", () => {
        expect(
            chooseOperationParent([
                enc("d1", "outpatient", T("07:00")),
                enc("d2", "outpatient", T("09:00")),
            ]).id,
        ).toBe("d2");
    });

    it("else nowhere, and the route creates a day case", () => {
        expect(chooseOperationParent([])).toBeNull();
    });
});

import { describe, expect, it } from "vitest";

import {
    ENCOUNTER_EXPAND,
    ENCOUNTER_TYPES,
    admissionFromBooking,
    bedLabel,
    canReadEncounters,
    detailFormValue,
    childTypesOf,
    procedureFromBooking,
    topLevelTypes,
    childEncountersFilter,
    encounterCodeRecordsOf,
    encounterDetailOf,
    isOpenEncounter,
    topLevelEncountersFilter,
    bookingOperationQuery,
    encounterLevelQuery,
    openOfTypeQuery,
    openStaysQuery,
    patientRecordPath,
} from "@/lib/encounter-types.js";

import { loadHook } from "../../hooks/load-hook.js";

/**
 * The client's copy of the encounter registry holds only display data, but
 * its types, tables and expand must match the server's registry, or the
 * screen asks for tables the server does not write (specs/encounters/plan.md).
 */

const server = loadHook("encounters.js");

describe("the client registry matches the server's", () => {
    it("has the same types", () => {
        expect(Object.keys(ENCOUNTER_TYPES).sort()).toEqual(
            Object.keys(server.ENCOUNTER_TYPES).sort(),
        );
    });

    it("names the same detail tables, codes tables, parents and timing", () => {
        Object.entries(ENCOUNTER_TYPES).forEach(([name, type]) => {
            const theirs = server.ENCOUNTER_TYPES[name];
            expect(type.detail).toBe(theirs.detail);
            expect(type.codes).toBe(theirs.codes);
            expect(type.parents).toEqual(theirs.parents);
            expect(type.timing).toBe(theirs.timing);
            expect(type.fields).toEqual(theirs.fields);
        });
    });

    it("builds the same expand", () => {
        expect(ENCOUNTER_EXPAND.split(",").sort()).toEqual(
            server.encounterExpand().split(",").sort(),
        );
    });
});

describe("reading", () => {
    it("receptionists cannot read encounters", () => {
        expect(canReadEncounters("receptionist")).toBe(false);
        expect(canReadEncounters("doctor")).toBe(true);
        expect(canReadEncounters("admin")).toBe(true);
        expect(canReadEncounters(undefined)).toBe(false);
    });

    it("finds an expanded encounter's detail row and ordered codes", () => {
        const encounter = {
            type: "procedure",
            expand: {
                procedureEncounters_via_encounter: [{ id: "d1" }],
                procedureEncounterCodes_via_encounter: [
                    { id: "c2", position: 1 },
                    { id: "c1", position: 0 },
                ],
            },
        };
        expect(encounterDetailOf(encounter)).toEqual({ id: "d1" });
        expect(encounterCodeRecordsOf(encounter).map((c) => c.id)).toEqual([
            "c1",
            "c2",
        ]);
    });

    it("a type without codes has none", () => {
        expect(
            encounterCodeRecordsOf({ type: "admission", expand: {} }),
        ).toEqual([]);
    });

    it("a period is open until it has an end time", () => {
        expect(isOpenEncounter({ type: "admission", endedAt: "" })).toBe(true);
        expect(
            isOpenEncounter({
                type: "admission",
                endedAt: "2026-12-10 08:00:00.000Z",
            }),
        ).toBe(false);
    });
});

describe("tree filters", () => {
    const id = "abcdefghijklmn1";

    it("loads a patient's top level, hiding entries in error by default", () => {
        expect(topLevelEncountersFilter(id)).toBe(
            `patient = "${id}" && parent = "" && enteredInError = false`,
        );
        expect(topLevelEncountersFilter(id, { showInError: true })).toBe(
            `patient = "${id}" && parent = ""`,
        );
    });

    it("loads a node's children", () => {
        expect(childEncountersFilter(id)).toBe(
            `parent = "${id}" && enteredInError = false`,
        );
    });

    it("refuses anything that is not a record id", () => {
        expect(() => childEncountersFilter('x" || true || "')).toThrow();
    });
});

describe("live queries", () => {
    const patient = "abcdefghijklmn1";
    const parent = "abcdefghijklmn2";
    const booking = "abcdefghijklmn3";
    const queries = {
        "a top level": encounterLevelQuery({ patientId: patient }),
        "a top level with errors": encounterLevelQuery({
            patientId: patient,
            showInError: true,
        }),
        "a node's children": encounterLevelQuery({ parentId: parent }),
        "a patient's open stays": openStaysQuery(patient),
        "open admissions": openOfTypeQuery("admission"),
        "open day cases": openOfTypeQuery("outpatient"),
        "a booking's operation": bookingOperationQuery(booking, patient),
    };

    // PocketBase sends an update only if the record matches the subscription
    // filter after the change, so a watch on endedAt or enteredInError never
    // hears the discharge or error mark that removes a row.
    it.each(Object.entries(queries))(
        "%s watches only fields that never change",
        (_name, query) => {
            const fields = query.watch.match(/[a-zA-Z_.]+(?=\s*(=|!=))/g);
            expect(fields.length).toBeGreaterThan(0);
            for (const field of fields) {
                expect(["patient", "parent", "type"]).toContain(field);
            }
        },
    );

    it("the fetch narrows what is watched, for queries on one collection", () => {
        for (const [name, query] of Object.entries(queries)) {
            if (query.watchCollection) continue;
            expect(query.filter.startsWith(query.watch), name).toBe(true);
        }
    });

    it("a booking's operation is watched on encounters, where an error mark lands", () => {
        const query = queries["a booking's operation"];
        expect(query.collection).toBe("procedureEncounters");
        expect(query.watchCollection).toBe("encounters");
        expect(query.filter).toContain(`bookedProcedure = "${booking}"`);
    });

    it("loads nothing without its ids", () => {
        expect(encounterLevelQuery({})).toBeNull();
        expect(openStaysQuery(null)).toBeNull();
        expect(bookingOperationQuery(booking, null)).toBeNull();
    });
});

describe("patientRecordPath", () => {
    const patient = "abcdefghijklmn1";
    const encounter = "abcdefghijklmn2";

    it("opens the record, or the record at one encounter", () => {
        expect(patientRecordPath(patient)).toBe(`/patients/${patient}`);
        expect(patientRecordPath(patient, encounter)).toBe(
            `/patients/${patient}?encounter=${encounter}`,
        );
    });

    it("refuses anything that is not a record id", () => {
        expect(() => patientRecordPath(patient, "../x")).toThrow();
    });
});

describe("what a row offers", () => {
    it("a procedure can be added under an admission or a day case", () => {
        expect(childTypesOf("admission")).toEqual(["procedure"]);
        expect(childTypesOf("outpatient")).toEqual(["procedure"]);
        expect(childTypesOf("procedure")).toEqual([]);
    });

    it("a record starts with an admission or a day case", () => {
        expect(topLevelTypes()).toEqual(["admission", "outpatient"]);
    });
});

describe("forms started from a booking", () => {
    const booking = {
        addedBy: "surgeon1",
        diagnosis: "C5-6 disc prolapse",
        anesthesia: "GA",
        bed: "Bed-16",
    };

    it("Admit takes the booking's surgeon, diagnosis and planned bed", () => {
        expect(admissionFromBooking(booking)).toEqual({
            encounter: { provider: "surgeon1", remarks: "" },
            detail: {
                admissionType: "elective",
                diagnosis: "C5-6 disc prolapse",
                ward: "",
                bed: "Bed-16",
            },
        });
    });

    it("Admit does not offer a bed an earlier admission wrote", () => {
        expect(
            admissionFromBooking({ ...booking, bed: "3B / 12" }).detail.bed,
        ).toBe("");
    });

    it("Record operation starts from what was planned", () => {
        const { encounter, detail } = procedureFromBooking(booking);
        expect(encounter.provider).toBe("surgeon1");
        expect(detail.anesthesia).toBe("GA");
        expect(detail.preopDiagnosis).toBe("C5-6 disc prolapse");
        expect(detail.postopDiagnosis).toBe("C5-6 disc prolapse");
        expect(detail.incisionTime).toBe("");
    });
});

describe("shared with the server", () => {
    it("labels a bed as the server writes it onto bookings", () => {
        for (const [ward, bed] of [
            ["3B", "12"],
            ["", "12"],
            ["ICU", ""],
            ["", ""],
        ]) {
            expect(bedLabel(ward, bed)).toBe(server.bedLabel(ward, bed));
        }
    });
});

describe("detailFormValue", () => {
    it("keeps only the type's own fields, blank when missing", () => {
        expect(
            detailFormValue("admission", {
                id: "d1",
                encounter: "e1",
                collectionName: "admissionEncounters",
                ward: "3B",
                bed: "12",
            }),
        ).toEqual({ admissionType: "", diagnosis: "", ward: "3B", bed: "12" });
    });
});

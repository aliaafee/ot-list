/// <reference path="../pb_data/types.d.ts" />

/**
 * Encounters: a patient's record as a tree (specs/encounters/plan.md).
 *
 * Three parts:
 *
 *   ENCOUNTER_TYPES     the type registry - the one statement of how types
 *                       differ (detail table, allowed parents, timing, rules)
 *   validateEncounter   the rules, as a pure function of an encounter and the
 *                       rows around it, so they can be unit-tested
 *   createEncounter,    the writes, called by the /api/encounters/* routes in
 *   updateEncounter,    transactions.pb.js inside runInTransaction. They load
 *   setEnteredInError   the rows the rules need and hand them to the
 *                       validator.
 *
 * Lives in its own module because a hook handler runs in its own scope and
 * cannot see functions defined alongside it in the .pb.js file.
 */

// ---------------------------------------------------------------------------
// Time
// ---------------------------------------------------------------------------

/**
 * A stored or submitted timestamp as milliseconds, or null when empty.
 * PocketBase stores "2026-12-09 06:19:37.476Z"; clients send ISO strings.
 * Returns NaN for something that is not a time, which the caller reports.
 */
function toMs(value) {
    if (value === null || value === undefined || value === "") return null;
    return Date.parse(String(value).trim().replace(" ", "T"));
}

const isBadTime = (ms) => ms !== null && Number.isNaN(ms);

// ---------------------------------------------------------------------------
// Type-specific rules
// ---------------------------------------------------------------------------

/**
 * A procedure's times run in order: into the room, incision, closure, out of
 * the room. Each comparison applies only when both values are set, and a
 * closure needs an incision (plan, "Time").
 */
function validateProcedureDetail(encounter, detail, context) {
    const errors = [];
    const incision = toMs(detail.incisionTime);
    const closure = toMs(detail.closureTime);
    const start = toMs(encounter.startedAt);
    const end = toMs(encounter.endedAt);

    if (isBadTime(incision)) errors.push("incisionTime is not a valid time");
    if (isBadTime(closure)) errors.push("closureTime is not a valid time");
    if (errors.length) return errors;

    if (closure !== null && incision === null) {
        errors.push("closureTime cannot be set without incisionTime");
    }
    if (incision !== null && start !== null && incision < start) {
        errors.push(
            "The incision cannot be before the patient entered the room",
        );
    }
    if (incision !== null && closure !== null && closure < incision) {
        errors.push("Closure cannot be before the incision");
    }
    if (incision !== null && end !== null && incision > end) {
        errors.push("The incision cannot be after the patient left the room");
    }
    if (closure !== null && end !== null && closure > end) {
        errors.push("Closure cannot be after the patient left the room");
    }

    // The booking link: same patient, and no other live procedure encounter
    // records the same booking. Checked here rather than by a unique index,
    // because an encounter marked in error must not keep blocking it.
    if (detail.bookedProcedure) {
        const booking = context.booking;
        if (!booking) {
            errors.push("The linked booking does not exist");
        } else if (booking.patient !== encounter.patient) {
            errors.push("The linked booking is for a different patient");
        }
        if (context.otherEncountersForBooking > 0) {
            errors.push(
                "Another procedure encounter is already linked to this booking",
            );
        }
    }

    return errors;
}

// ---------------------------------------------------------------------------
// Beds on bookings
// ---------------------------------------------------------------------------

/**
 * The bed as the OT lists show it: "Ward / Bed", or whichever is given.
 */
function bedLabel(ward, bed) {
    const w = String(ward || "").trim();
    const b = String(bed || "").trim();
    return w && b ? `${w} / ${b}` : w || b;
}

/**
 * The OT days, as "YYYY-MM-DD" bounds, whose bookings show an admission's bed:
 * from the later of the admission date and today, to the discharge date if
 * there is one. Past days are left alone, so a printed list from before a
 * bed move or a discharge is not rewritten. Null when no day qualifies.
 *
 * The bed is copied onto bookings because receptionists print the lists and
 * cannot read encounters (specs/encounters/README.md, "Beds on the OT list").
 */
function bedWindow(admittedDate, dischargedDate, today) {
    if (!admittedDate) return null;
    const from = admittedDate > today ? admittedDate : today;
    const to = dischargedDate || null;
    if (to && to < from) return null;
    return { from, to };
}

/**
 * Where an operation recorded from a booking goes: under the patient's open
 * admission, else under their open day case (the latest), else nowhere -
 * and the route creates a day case for it. `open` is the patient's open,
 * live admission and outpatient encounters.
 */
function chooseOperationParent(open) {
    const admission = open.find((e) => e.type === "admission");
    if (admission) return admission;
    const dayCases = open
        .filter((e) => e.type === "outpatient")
        .sort((a, b) => (toMs(b.startedAt) || 0) - (toMs(a.startedAt) || 0));
    return dayCases[0] || null;
}

// ---------------------------------------------------------------------------
// The registry
// ---------------------------------------------------------------------------

/**
 * One entry per encounter type. Adding a type is one migration (a new `type`
 * value and, if needed, a <type>Encounters table) plus an entry here and in
 * src/lib/encounter-types.js. The routes and the rules read only this.
 *
 *   detail            the detail table, or null
 *   fields            the detail fields a client may write
 *   parents           types it may sit under; [] means top level only
 *   timing            "period" (open until endedAt is set) or "instant"
 *                     (a moment; endedAt stays empty)
 *   withinParent      its times must fall inside its parent's
 *   onePerPatientOpen a patient may have only one open encounter of this type
 *   codes             its NSPC codes table, or null
 *   validateDetail    optional (encounter, detail, context) => string[]
 *   afterWrite        optional (txApp, authRecord, record) => void, run in
 *                     the same transaction after the encounter and its detail
 *                     are saved, and when it is unmarked from entered in error
 */
const ENCOUNTER_TYPES = {
    admission: {
        detail: "admissionEncounters",
        fields: ["admissionType", "diagnosis", "ward", "bed"],
        parents: [],
        timing: "period",
        withinParent: false,
        onePerPatientOpen: true,
        codes: null,
        afterWrite: syncAdmissionBeds,
    },
    outpatient: {
        detail: "outpatientEncounters",
        fields: ["visitType", "diagnosis"],
        parents: [],
        timing: "period",
        withinParent: false,
        onePerPatientOpen: false,
        codes: null,
    },
    procedure: {
        detail: "procedureEncounters",
        fields: [
            "bookedProcedure",
            "incisionTime",
            "closureTime",
            "anesthesia",
            "assistants",
            "anesthetist",
            "scrubNurse",
            "preopDiagnosis",
            "postopDiagnosis",
            "findings",
            "steps",
            "implants",
        ],
        parents: ["admission", "outpatient"],
        timing: "period",
        withinParent: true,
        onePerPatientOpen: false,
        codes: "procedureEncounterCodes",
        validateDetail: validateProcedureDetail,
    },
};

/** Fields of `encounters` a client may set when creating one. */
const CREATE_FIELDS = [
    "patient",
    "type",
    "parent",
    "startedAt",
    "endedAt",
    "provider",
    "remarks",
];

/** Fields of `encounters` that never change after creation. */
const FIXED_FIELDS = ["patient", "type", "parent"];

/** Fields of `encounters` a client may change on an existing one. */
const UPDATE_FIELDS = ["startedAt", "endedAt", "provider", "remarks"];

/** The detail fields that are timestamps, so they are compared as times. */
const DETAIL_TIME_FIELDS = ["incisionTime", "closureTime"];

/**
 * The expand that brings back an encounter with everything hanging off it,
 * built from the registry. The client builds the same string from its copy
 * in src/lib/encounter-types.js.
 */
function encounterExpand(types = ENCOUNTER_TYPES) {
    const parts = ["provider"];
    Object.values(types).forEach((type) => {
        if (type.detail) {
            parts.push(`${type.detail}_via_encounter`);
            if (type.fields.indexOf("bookedProcedure") !== -1) {
                parts.push(`${type.detail}_via_encounter.bookedProcedure`);
            }
        }
        if (type.codes) {
            parts.push(`${type.codes}_via_encounter.concept`);
            parts.push(`${type.codes}_via_encounter.spinalLevels`);
        }
    });
    return parts.join(",");
}

// ---------------------------------------------------------------------------
// The rules
// ---------------------------------------------------------------------------

/**
 * Every rule an encounter must satisfy, as a list of messages; empty when it
 * is valid. Pure: the route loads the rows around the encounter and passes
 * them in `context`.
 *
 * @param {Object} types - the registry (a test passes its own)
 * @param {Object} encounter - the encounter as it will be saved: patient,
 *   type, parent, startedAt, endedAt, and id when it already exists
 * @param {Object} context
 * @param {Object} [context.existing] - the stored encounter, on update
 * @param {Object} [context.detail] - the detail fields as they will be saved
 * @param {boolean} [context.hasCodes] - codes were submitted
 * @param {Object} [context.parent] - the parent encounter, if one was named
 * @param {Object[]} [context.children] - the encounter's children, on update
 * @param {number} [context.openOfSameType] - the patient's other open,
 *   live encounters of the same type
 * @param {Object} [context.booking] - the linked booking ({ patient })
 * @param {number} [context.otherEncountersForBooking] - other live procedure
 *   encounters linked to the same booking
 */
function validateEncounter(types, encounter, context = {}) {
    const errors = [];
    const type = types[encounter.type];

    if (!type) {
        return [`Unknown encounter type: ${encounter.type || "(none)"}`];
    }

    // Fixed after creation.
    if (context.existing) {
        FIXED_FIELDS.forEach((field) => {
            if ((encounter[field] || "") !== (context.existing[field] || "")) {
                errors.push(`${field} cannot be changed`);
            }
        });
    }

    if (!encounter.patient) errors.push("patient is required");

    // What may be submitted with the type.
    if (context.detail && !type.detail) {
        errors.push(`A ${encounter.type} encounter has no detail fields`);
    }
    if (context.detail && type.detail) {
        Object.keys(context.detail).forEach((field) => {
            if (type.fields.indexOf(field) === -1) {
                errors.push(`Unknown field for ${encounter.type}: ${field}`);
            }
        });
    }
    if (context.hasCodes && !type.codes) {
        errors.push(`A ${encounter.type} encounter is not coded`);
    }

    // Times.
    const start = toMs(encounter.startedAt);
    const end = toMs(encounter.endedAt);
    if (start === null) errors.push("startedAt is required");
    if (isBadTime(start)) errors.push("startedAt is not a valid time");
    if (isBadTime(end)) errors.push("endedAt is not a valid time");
    if (type.timing === "instant" && end !== null) {
        errors.push(`A ${encounter.type} encounter has no end time`);
    }
    if (
        type.timing === "period" &&
        start !== null &&
        end !== null &&
        end < start
    ) {
        errors.push("endedAt cannot be before startedAt");
    }
    // Bad input stops here: the remaining rules compare these times.
    if (errors.length) return errors;

    // Parent.
    const parent = context.parent;
    if (type.parents.length === 0) {
        if (encounter.parent) {
            errors.push(`A ${encounter.type} encounter cannot have a parent`);
        }
    } else if (!encounter.parent) {
        errors.push(
            `A ${encounter.type} encounter must be under one of: ${type.parents.join(", ")}`,
        );
    } else if (!parent) {
        errors.push("The parent encounter does not exist");
    } else {
        if (type.parents.indexOf(parent.type) === -1) {
            errors.push(
                `A ${encounter.type} encounter cannot be under a ${parent.type} encounter`,
            );
        }
        if (parent.patient !== encounter.patient) {
            errors.push("The parent encounter is for a different patient");
        }
        if (parent.enteredInError) {
            errors.push("The parent encounter is marked entered in error");
        }

        // Within the parent. Only the times are checked, so an encounter can
        // still be added or edited under a closed parent: operation notes are
        // often completed after discharge.
        if (type.withinParent) {
            const parentStart = toMs(parent.startedAt);
            const parentEnd = toMs(parent.endedAt);
            if (parentStart !== null && start < parentStart) {
                errors.push(
                    `It cannot start before its ${parent.type} started`,
                );
            }
            if (parentEnd !== null && start > parentEnd) {
                errors.push(`It cannot start after its ${parent.type} ended`);
            }
            if (parentEnd !== null && end !== null && end > parentEnd) {
                errors.push(`It cannot end after its ${parent.type} ended`);
            }
        }
    }

    // Its children, which must still fit if this encounter's times move.
    (context.children || []).forEach((child) => {
        const childType = types[child.type];
        if (child.enteredInError || !childType || !childType.withinParent) {
            return;
        }
        const childStart = toMs(child.startedAt);
        const childEnd = toMs(child.endedAt);
        if (childStart !== null && childStart < start) {
            errors.push(`A ${child.type} in it starts before it would start`);
        }
        if (end !== null) {
            if (childStart !== null && childStart > end) {
                errors.push(`A ${child.type} in it starts after it would end`);
            } else if (childEnd === null && childType.timing === "period") {
                errors.push(
                    `It cannot end while a ${child.type} in it is still open`,
                );
            } else if (childEnd !== null && childEnd > end) {
                errors.push(`A ${child.type} in it ends after it would end`);
            }
        }
    });

    // One open per patient.
    if (
        type.onePerPatientOpen &&
        type.timing === "period" &&
        end === null &&
        context.openOfSameType > 0
    ) {
        errors.push(`The patient already has an open ${encounter.type}`);
    }

    // The type's own detail rules.
    if (type.validateDetail) {
        errors.push(
            ...type.validateDetail(encounter, context.detail || {}, context),
        );
    }

    return errors;
}

/**
 * Whether an encounter may be marked entered in error: there is a reason,
 * and none of its children is still live. Children are marked first, one by
 * one, so nothing disappears from the record by accident.
 */
function validateMarkInError(encounter, { reason, liveChildren }) {
    const errors = [];
    if (encounter.enteredInError) {
        errors.push("The encounter is already marked entered in error");
    }
    if (!String(reason || "").trim()) {
        errors.push("A reason is required");
    }
    if (liveChildren > 0) {
        errors.push("Mark the encounters inside it as entered in error first");
    }
    return errors;
}

// ---------------------------------------------------------------------------
// Reading records into the plain objects the rules take
// ---------------------------------------------------------------------------

const ENCOUNTER_READ_FIELDS = [
    "id",
    "patient",
    "type",
    "parent",
    "startedAt",
    "endedAt",
];

function plainEncounter(record) {
    const plain = {};
    ENCOUNTER_READ_FIELDS.forEach((field) => {
        plain[field] = field === "id" ? record.id : record.getString(field);
    });
    plain.enteredInError = record.getBool("enteredInError");
    return plain;
}

/** Only the keys in `allowed`, so a client cannot write anything else. */
function pick(source, allowed) {
    const out = {};
    allowed.forEach((key) => {
        if (source && Object.prototype.hasOwnProperty.call(source, key)) {
            out[key] = source[key];
        }
    });
    return out;
}

/** Fields the client sent that it may not set, for a clear error. */
function unknownKeys(source, allowed) {
    return Object.keys(source || {}).filter(
        (key) => allowed.indexOf(key) === -1,
    );
}

/** A date value as a string the rules can read, whatever it was sent as. */
function timeString(value) {
    if (value === null || value === undefined) return "";
    return String(value);
}

// ---------------------------------------------------------------------------
// Loading the context
// ---------------------------------------------------------------------------

function findOrNull(txApp, collection, id) {
    if (!id) return null;
    try {
        return txApp.findRecordById(collection, id);
    } catch (err) {
        return null;
    }
}

function detailRecordOf(txApp, type, encounterId) {
    if (!type.detail) return null;
    const rows = txApp.findRecordsByFilter(
        type.detail,
        "encounter = {:id}",
        "",
        1,
        0,
        { id: encounterId },
    );
    return rows.length ? rows[0] : null;
}

function liveChildren(txApp, encounterId) {
    return txApp.findRecordsByFilter(
        "encounters",
        "parent = {:id} && enteredInError = false",
        "",
        0,
        0,
        { id: encounterId },
    );
}

/** The rows around an encounter that validateEncounter needs. */
function loadContext(txApp, encounter, detail, { existing, hasCodes }) {
    const type = ENCOUNTER_TYPES[encounter.type];
    const context = { detail, hasCodes, existing };

    if (!type) return context;

    if (encounter.parent) {
        const parent = findOrNull(txApp, "encounters", encounter.parent);
        context.parent = parent ? plainEncounter(parent) : null;
    }

    if (encounter.id) {
        context.children = txApp
            .findRecordsByFilter("encounters", "parent = {:id}", "", 0, 0, {
                id: encounter.id,
            })
            .map(plainEncounter);
    }

    if (type.onePerPatientOpen && !encounter.endedAt) {
        context.openOfSameType = txApp.findRecordsByFilter(
            "encounters",
            "patient = {:patient} && type = {:type} && endedAt = '' && enteredInError = false && id != {:id}",
            "",
            0,
            0,
            {
                patient: encounter.patient,
                type: encounter.type,
                id: encounter.id || "",
            },
        ).length;
    }

    if (detail && detail.bookedProcedure && type.detail) {
        const booking = findOrNull(
            txApp,
            "bookedProcedures",
            detail.bookedProcedure,
        );
        context.booking = booking
            ? { patient: booking.getString("patient") }
            : null;
        context.otherEncountersForBooking = txApp.findRecordsByFilter(
            type.detail,
            "bookedProcedure = {:booking} && encounter != {:id} && encounter.enteredInError = false",
            "",
            0,
            0,
            { booking: detail.bookedProcedure, id: encounter.id || "" },
        ).length;
    }

    return context;
}

function refuse(errors) {
    if (errors.length) {
        throw new BadRequestError(errors.join(". "));
    }
}

function writeCodes(txApp, type, record, codes) {
    const { syncCodes } = require(`${__hooks}/procedure-codes.js`);
    syncCodes(
        txApp,
        { collection: type.codes, ownerField: "encounter", owner: record },
        codes,
    );
}

function adjustChildCount(txApp, parentId, delta) {
    if (!parentId) return;
    const parent = txApp.findRecordById("encounters", parentId);
    parent.set("childCount", Math.max(0, parent.getInt("childCount") + delta));
    txApp.save(parent);
}

// ---------------------------------------------------------------------------
// The writes
// ---------------------------------------------------------------------------

/**
 * POST /api/encounters/create - { encounter, detail?, codes? }.
 * Creates the encounter, its detail row (if the type has one) and its codes
 * (if the type is coded), and counts it on its parent.
 */
function createEncounter(txApp, authRecord, body) {
    const input = body.encounter || {};
    const detailInput = body.detail || null;
    const hasCodes = body.codes !== undefined;

    refuse(
        unknownKeys(input, CREATE_FIELDS).map(
            (key) => `Unknown encounter field: ${key}`,
        ),
    );

    const encounter = pick(input, CREATE_FIELDS);
    encounter.startedAt = timeString(encounter.startedAt);
    encounter.endedAt = timeString(encounter.endedAt);
    const detail = detailInput ? { ...detailInput } : null;
    DETAIL_TIME_FIELDS.forEach((field) => {
        if (detail && field in detail)
            detail[field] = timeString(detail[field]);
    });

    refuse(
        validateEncounter(
            ENCOUNTER_TYPES,
            encounter,
            loadContext(txApp, encounter, detail, { hasCodes }),
        ),
    );

    const type = ENCOUNTER_TYPES[encounter.type];

    const record = new Record(txApp.findCollectionByNameOrId("encounters"));
    Object.keys(encounter).forEach((key) => record.set(key, encounter[key]));
    record.set("childCount", 0);
    record.set("enteredInError", false);
    record.set("creator", authRecord.id);
    record.set("updater", authRecord.id);
    txApp.save(record);

    // Every encounter of a type with a detail table has exactly one row in it.
    if (type.detail) {
        const detailRecord = new Record(
            txApp.findCollectionByNameOrId(type.detail),
        );
        detailRecord.set("encounter", record.id);
        Object.keys(detail || {}).forEach((key) =>
            detailRecord.set(key, detail[key]),
        );
        txApp.save(detailRecord);
    }

    if (type.codes && hasCodes) {
        writeCodes(txApp, type, record, body.codes);
    }

    adjustChildCount(txApp, encounter.parent, +1);

    if (type.afterWrite) type.afterWrite(txApp, authRecord, record);

    return record.id;
}

/**
 * POST /api/encounters/update - { id, encounter?, detail?, codes? }.
 * Changes times, provider, remarks and detail fields. Type, patient and
 * parent never change: a wrongly placed encounter is marked entered in error
 * and recorded again. Codes are replaced only when `codes` is sent, so an
 * edit to the remarks cannot wipe them.
 */
function updateEncounter(txApp, authRecord, body) {
    if (!body.id) throw new BadRequestError("Missing required field: id");

    const record = findOrNull(txApp, "encounters", body.id);
    if (!record) throw new NotFoundError("Encounter not found");
    if (record.getBool("enteredInError")) {
        throw new BadRequestError(
            "An encounter marked entered in error cannot be edited",
        );
    }

    const existing = plainEncounter(record);
    const type = ENCOUNTER_TYPES[existing.type];
    if (!type) {
        throw new BadRequestError(`Unknown encounter type: ${existing.type}`);
    }

    const input = body.encounter || {};
    const hasCodes = body.codes !== undefined;

    // A fixed field may be sent unchanged; validateEncounter refuses a change.
    refuse(
        unknownKeys(input, UPDATE_FIELDS.concat(FIXED_FIELDS)).map(
            (key) => `Unknown encounter field: ${key}`,
        ),
    );

    const changes = pick(input, UPDATE_FIELDS);
    ["startedAt", "endedAt"].forEach((field) => {
        if (field in changes) changes[field] = timeString(changes[field]);
    });
    const encounter = {
        ...existing,
        ...pick(input, FIXED_FIELDS),
        ...changes,
    };

    // The detail as it will be saved: stored values overlaid with the
    // changes, so the rules see the whole row.
    const detailRecord = detailRecordOf(txApp, type, record.id);
    const detailChanges = body.detail ? { ...body.detail } : null;
    DETAIL_TIME_FIELDS.forEach((field) => {
        if (detailChanges && field in detailChanges) {
            detailChanges[field] = timeString(detailChanges[field]);
        }
    });
    let detail = null;
    if (type.detail) {
        detail = {};
        type.fields.forEach((field) => {
            if (detailRecord) detail[field] = detailRecord.getString(field);
        });
        Object.assign(detail, detailChanges || {});
    } else if (detailChanges) {
        detail = detailChanges;
    }

    refuse(
        validateEncounter(
            ENCOUNTER_TYPES,
            encounter,
            loadContext(txApp, encounter, detail, { existing, hasCodes }),
        ),
    );

    Object.keys(changes).forEach((key) => record.set(key, changes[key]));
    record.set("updater", authRecord.id);
    txApp.save(record);

    if (type.detail && detailChanges) {
        const target =
            detailRecord ||
            new Record(txApp.findCollectionByNameOrId(type.detail));
        target.set("encounter", record.id);
        Object.keys(detailChanges).forEach((key) =>
            target.set(key, detailChanges[key]),
        );
        txApp.save(target);
    }

    if (type.codes && hasCodes) {
        writeCodes(txApp, type, record, body.codes);
    }

    if (type.afterWrite) type.afterWrite(txApp, authRecord, record);

    return record.id;
}

/**
 * POST /api/encounters/mark-entered-in-error - { id, reason } to mark, or
 * { id, undo: true } to unmark (admins only).
 *
 * Nothing is deleted from the record: a mistaken encounter is flagged, keeps
 * its detail, codes and children, is hidden by default, and is ignored by
 * every rule that looks at other encounters.
 */
function setEnteredInError(txApp, authRecord, body) {
    if (!body.id) throw new BadRequestError("Missing required field: id");

    const record = findOrNull(txApp, "encounters", body.id);
    if (!record) throw new NotFoundError("Encounter not found");
    const encounter = plainEncounter(record);

    if (body.undo) {
        if (authRecord.getString("role") !== "admin") {
            throw new ForbiddenError(
                "Only an admin can unmark an entry made in error",
            );
        }
        if (!encounter.enteredInError) {
            throw new BadRequestError(
                "The encounter is not marked entered in error",
            );
        }

        // Back in the record, it has to satisfy every rule again, as of now.
        const live = { ...encounter, enteredInError: false };
        const type = ENCOUNTER_TYPES[live.type];
        const detailRecord = type
            ? detailRecordOf(txApp, type, record.id)
            : null;
        let detail = null;
        if (type && type.detail && detailRecord) {
            detail = {};
            type.fields.forEach((field) => {
                const value = detailRecord.getString(field);
                if (value !== "") detail[field] = value;
            });
        }
        refuse(
            validateEncounter(
                ENCOUNTER_TYPES,
                live,
                loadContext(txApp, live, detail, { existing: encounter }),
            ),
        );

        record.set("enteredInError", false);
        record.set("enteredInErrorReason", "");
        record.set("enteredInErrorBy", "");
        record.set("enteredInErrorAt", "");
        record.set("updater", authRecord.id);
        txApp.save(record);
        adjustChildCount(txApp, encounter.parent, +1);
        if (type && type.afterWrite) type.afterWrite(txApp, authRecord, record);
        return record.id;
    }

    refuse(
        validateMarkInError(encounter, {
            reason: body.reason,
            liveChildren: liveChildren(txApp, record.id).length,
        }),
    );

    record.set("enteredInError", true);
    record.set("enteredInErrorReason", String(body.reason).trim());
    record.set("enteredInErrorBy", authRecord.id);
    record.set("enteredInErrorAt", new Date().toISOString());
    record.set("updater", authRecord.id);
    txApp.save(record);
    adjustChildCount(txApp, encounter.parent, -1);
    return record.id;
}

/**
 * After an admission is written: its ward and bed onto the patient's live
 * bookings on OT days within it, from today on (see bedWindow). Runs on
 * admitting, moving bed, discharging and unmarking.
 *
 * An admission marked entered in error is never passed here; the bookings
 * keep the bed they had, for staff to correct by hand.
 */
function syncAdmissionBeds(txApp, authRecord, record) {
    if (record.getBool("enteredInError")) return;

    const { hospitalDateOf, todayDate } = require(`${__hooks}/app-settings.js`);
    const days = bedWindow(
        hospitalDateOf(txApp, record.getString("startedAt")),
        hospitalDateOf(txApp, record.getString("endedAt")),
        todayDate(txApp),
    );
    if (!days) return;

    const detail = detailRecordOf(txApp, ENCOUNTER_TYPES.admission, record.id);
    if (!detail) return;
    const label = bedLabel(detail.getString("ward"), detail.getString("bed"));
    if (!label) return;

    const filter =
        "patient = {:patient} && removed = false && procedureDay.date >= {:from}" +
        (days.to ? " && procedureDay.date <= {:to}" : "");
    const bookings = txApp.findRecordsByFilter(
        "bookedProcedures",
        filter,
        "",
        0,
        0,
        {
            patient: record.getString("patient"),
            from: `${days.from} 00:00:00.000Z`,
            to: days.to ? `${days.to} 23:59:59.999Z` : "",
        },
    );

    bookings.forEach((booking) => {
        if (booking.getString("bed") === label) return;
        booking.set("bed", label);
        booking.set("updater", authRecord.id);
        txApp.save(booking);
    });
}

/**
 * POST /api/encounters/record-operation - { bookedProcedureId, encounter,
 * detail?, codes? }.
 *
 * Records an operation done for a booking: a procedure encounter linked to
 * the booking, under the patient's open admission or open day case. A patient
 * with neither was not admitted, so a day-case (outpatient) encounter is
 * created for them first, starting when the operation started and left open
 * until they leave. One transaction: both or neither.
 *
 * Returns { id, parentId, createdDayCase }.
 */
function recordOperation(txApp, authRecord, body) {
    if (!body.bookedProcedureId) {
        throw new BadRequestError("Missing required field: bookedProcedureId");
    }
    const booking = findOrNull(
        txApp,
        "bookedProcedures",
        body.bookedProcedureId,
    );
    if (!booking) throw new NotFoundError("Booking not found");
    if (booking.getBool("removed")) {
        throw new BadRequestError("The booking has been removed");
    }

    const patient = booking.getString("patient");
    const input = body.encounter || {};

    const open = txApp
        .findRecordsByFilter(
            "encounters",
            "patient = {:patient} && (type = 'admission' || type = 'outpatient') && endedAt = '' && enteredInError = false",
            "",
            0,
            0,
            { patient },
        )
        .map(plainEncounter);

    let parent = chooseOperationParent(open);
    let createdDayCase = false;

    if (!parent) {
        const dayCaseId = createEncounter(txApp, authRecord, {
            encounter: {
                patient,
                type: "outpatient",
                startedAt: input.startedAt,
                provider: input.provider || "",
            },
            detail: {
                visitType: "dayCase",
                diagnosis: booking.getString("diagnosis"),
            },
        });
        parent = { id: dayCaseId };
        createdDayCase = true;
    }

    const id = createEncounter(txApp, authRecord, {
        encounter: {
            ...input,
            patient,
            type: "procedure",
            parent: parent.id,
        },
        detail: { ...(body.detail || {}), bookedProcedure: booking.id },
        codes: body.codes,
    });

    return { id, parentId: parent.id, createdDayCase };
}

module.exports = {
    ENCOUNTER_TYPES,
    bedLabel,
    bedWindow,
    chooseOperationParent,
    recordOperation,
    createEncounter,
    encounterExpand,
    setEnteredInError,
    toMs,
    updateEncounter,
    validateEncounter,
    validateMarkInError,
    validateProcedureDetail,
};

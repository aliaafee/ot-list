/**
 * The display side of the encounter type registry (specs/encounters/plan.md).
 *
 * The rules - allowed parents, time checks, one open admission - live only in
 * pb/pb_hooks/encounters.js and are enforced by the server. This copy holds
 * what the screen needs: labels, what the times and the provider are called
 * for each type, which tables to expand. tests/client/lib/encounter-types.test.js
 * checks that its types, tables and expand match the server's registry.
 */

export const ENCOUNTER_TYPES = {
    admission: {
        label: "Admission",
        detail: "admissionEncounters",
        fields: ["admissionType", "diagnosis", "ward", "bed"],
        codes: null,
        parents: [],
        timing: "period",
        startLabel: "Admitted",
        endLabel: "Discharged",
        closeAction: "Discharge",
        providerLabel: "Consultant",
    },
    outpatient: {
        label: "Day case",
        detail: "outpatientEncounters",
        fields: ["visitType", "diagnosis"],
        codes: null,
        parents: [],
        timing: "period",
        startLabel: "Arrived",
        endLabel: "Left",
        closeAction: "Close visit",
        providerLabel: "Consultant",
    },
    procedure: {
        label: "Procedure",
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
        codes: "procedureEncounterCodes",
        parents: ["admission", "outpatient"],
        timing: "period",
        startLabel: "Into operating room",
        endLabel: "Out of operating room",
        closeAction: null,
        providerLabel: "Operating surgeon",
        // The detail field linking back to the booking it was done from.
        bookingField: "bookedProcedure",
    },
};

/** Roles that can read encounters. Receptionists cannot (plan, "Rules"). */
const ENCOUNTER_ROLES = ["doctor", "admin"];

export function canReadEncounters(role) {
    return ENCOUNTER_ROLES.includes(role);
}

/**
 * Everything hanging off an encounter, in one expand: its detail row, its
 * codes with their concepts and levels, and the linked booking. Built from
 * the registry so a new type brings its own tables along. Must match
 * encounterExpand() in pb/pb_hooks/encounters.js.
 */
export const ENCOUNTER_EXPAND = (() => {
    const parts = ["provider"];
    Object.values(ENCOUNTER_TYPES).forEach((type) => {
        if (type.detail) {
            parts.push(`${type.detail}_via_encounter`);
            if (type.bookingField) {
                parts.push(`${type.detail}_via_encounter.${type.bookingField}`);
            }
        }
        if (type.codes) {
            parts.push(`${type.codes}_via_encounter.concept`);
            parts.push(`${type.codes}_via_encounter.spinalLevels`);
        }
    });
    return parts.join(",");
})();

/** An expanded encounter's detail row, or null. */
export function encounterDetailOf(encounter) {
    const type = ENCOUNTER_TYPES[encounter?.type];
    if (!type?.detail) return null;
    const rows = encounter.expand?.[`${type.detail}_via_encounter`];
    return (Array.isArray(rows) ? rows[0] : rows) ?? null;
}

/** An expanded encounter's NSPC code records, in their saved order. */
export function encounterCodeRecordsOf(encounter) {
    const type = ENCOUNTER_TYPES[encounter?.type];
    if (!type?.codes) return [];
    const rows = encounter.expand?.[`${type.codes}_via_encounter`] ?? [];
    return [...rows].sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
}

/** Open while a period type has no end time. Instants are never open. */
export function isOpenEncounter(encounter) {
    const type = ENCOUNTER_TYPES[encounter?.type];
    return type?.timing === "period" && !encounter.endedAt;
}

/**
 * The filters for loading a patient's tree a level at a time (plan,
 * "Reading the tree"). Entries marked in error are hidden unless asked for.
 */
export function topLevelEncountersFilter(
    patientId,
    { showInError = false } = {},
) {
    return withErrorFilter(
        `patient = "${recordId(patientId)}" && parent = ""`,
        showInError,
    );
}

export function childEncountersFilter(parentId, { showInError = false } = {}) {
    return withErrorFilter(`parent = "${recordId(parentId)}"`, showInError);
}

/**
 * Live queries: what a screen fetches (`filter`) and what it subscribes to
 * (`watch`, on `watchCollection`, default "encounters").
 *
 * PocketBase delivers an update event only if the record matches the
 * subscription filter after the change. A discharge sets `endedAt` and an
 * error mark sets `enteredInError`, so a subscription on "open" or "live"
 * would never hear the change that removes a row. `watch` therefore names
 * only fields that never change after creation (`patient`, `type`,
 * `parent`; specs/encounters/README.md, invariant 4), and the fetch narrows.
 */
export function encounterLevelQuery({ patientId, parentId, showInError }) {
    if (parentId) {
        return {
            filter: childEncountersFilter(parentId, { showInError }),
            watch: `parent = "${recordId(parentId)}"`,
        };
    }
    if (patientId) {
        return {
            filter: topLevelEncountersFilter(patientId, { showInError }),
            watch: `patient = "${recordId(patientId)}" && parent = ""`,
        };
    }
    return null;
}

const STAY_TYPES = '(type = "admission" || type = "outpatient")';
const OPEN_AND_LIVE = 'endedAt = "" && enteredInError = false';

/** A patient's open, live admission and day-case encounters. */
export function openStaysQuery(patientId) {
    if (!patientId) return null;
    const watch = `patient = "${recordId(patientId)}" && ${STAY_TYPES}`;
    return { filter: `${watch} && ${OPEN_AND_LIVE}`, watch };
}

/** Everyone's open, live encounters of one type (the Inpatients page). */
export function openOfTypeQuery(type) {
    if (!ENCOUNTER_TYPES[type]) throw new Error(`Unknown type: ${type}`);
    const watch = `type = "${type}"`;
    return { filter: `${watch} && ${OPEN_AND_LIVE}`, watch };
}

/**
 * The live procedure encounter recorded for a booking. Fetched from the
 * detail table, which holds the link; watched on the patient's procedure
 * encounters, because marking one in error changes only the `encounters` row.
 */
export function bookingOperationQuery(bookingId, patientId) {
    if (!bookingId || !patientId) return null;
    return {
        collection: "procedureEncounters",
        filter: `bookedProcedure = "${recordId(bookingId)}" && encounter.enteredInError = false`,
        watchCollection: "encounters",
        watch: `patient = "${recordId(patientId)}" && type = "procedure"`,
    };
}

/**
 * The patient record page, opened at one encounter if given: the tree opens
 * down to it and scrolls it into view.
 */
export function patientRecordPath(patientId, encounterId) {
    const path = `/patients/${recordId(patientId)}`;
    return encounterId ? `${path}?encounter=${recordId(encounterId)}` : path;
}

/** A PocketBase record id, checked before it is put into a filter. */
function recordId(id) {
    if (!/^[a-z0-9]{15}$/.test(String(id))) {
        throw new Error(`Not a record id: ${id}`);
    }
    return id;
}

function withErrorFilter(filter, showInError) {
    return showInError ? filter : `${filter} && enteredInError = false`;
}

/** The types that may be added under an encounter of `type`, in order. */
export function childTypesOf(type) {
    return Object.keys(ENCOUNTER_TYPES).filter((name) =>
        ENCOUNTER_TYPES[name].parents.includes(type),
    );
}

/** The top-level types, which a patient record can start. */
export function topLevelTypes() {
    return Object.keys(ENCOUNTER_TYPES).filter(
        (name) => ENCOUNTER_TYPES[name].parents.length === 0,
    );
}

/**
 * The Admit form, started from a booking on the OT list: the booking's
 * surgeon as consultant and its diagnosis. Its bed text is offered only when
 * it does not already look like a "Ward / Bed" label written by an earlier
 * admission. Times are left to the form.
 */
export function admissionFromBooking(booking) {
    return {
        encounter: { provider: booking?.addedBy || "", remarks: "" },
        detail: {
            admissionType: "elective",
            diagnosis: booking?.diagnosis || "",
            ward: "",
            bed:
                booking?.bed && !booking.bed.includes(" / ") ? booking.bed : "",
        },
    };
}

/**
 * The Record operation form, started from a booking: what was planned, for
 * staff to confirm or correct. Codes are copied separately, by the form, once
 * the catalogue is loaded. Nothing links the two after saving.
 */
export function procedureFromBooking(booking) {
    return {
        encounter: { provider: booking?.addedBy || "", remarks: "" },
        detail: {
            anesthesia: booking?.anesthesia || "",
            preopDiagnosis: booking?.diagnosis || "",
            postopDiagnosis: booking?.diagnosis || "",
            incisionTime: "",
            closureTime: "",
            assistants: "",
            anesthetist: "",
            scrubNurse: "",
            findings: "",
            steps: "",
            implants: "",
        },
    };
}

/**
 * The bed as the OT lists show it: "Ward / Bed", or whichever is given. The
 * same rule as bedLabel in pb/pb_hooks/encounters.js, which writes it onto
 * bookings.
 */
export function bedLabel(ward, bed) {
    const w = String(ward || "").trim();
    const b = String(bed || "").trim();
    return w && b ? `${w} / ${b}` : w || b;
}

/**
 * A detail record as the form edits it: only the type's own fields, so what
 * is sent back holds nothing the server would refuse.
 */
export function detailFormValue(type, detailRecord) {
    const out = {};
    for (const field of ENCOUNTER_TYPES[type]?.fields ?? []) {
        out[field] = detailRecord?.[field] ?? "";
    }
    return out;
}

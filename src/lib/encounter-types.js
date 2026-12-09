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

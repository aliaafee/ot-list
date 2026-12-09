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

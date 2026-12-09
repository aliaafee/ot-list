/// <reference path="../pb_data/types.d.ts" />

/**
 * Writing a procedure's coded procedures.
 *
 * Lives in its own module because a hook handler runs in its own scope and
 * cannot see functions defined alongside it in the .pb.js file - shared code
 * has to be require()d from inside the handler.
 */

/** Concept id of the catalogue's "not represented here" sentinel. */
const UNCODED_CONCEPT_ID = "NSX-00000";

/** Everything a procedure needs expanded to render in the list. */
const PROCEDURE_EXPAND = [
    "patient",
    "addedBy",
    "procedureDay",
    "creator",
    "updater",
    "bookedProcedureCodes_via_procedure.concept",
    "bookedProcedureCodes_via_procedure.spinalLevels",
];

/**
 * Replaces a procedure's coded procedures with the list the client sent.
 *
 * The picker always sends the whole list, so the stored rows are replaced
 * wholesale rather than diffed - `position` shifts whenever an entry is added
 * or removed, so a diff would be mostly rewrites anyway.
 *
 * Concepts and spinal levels arrive as catalogue ids ("NSX-00001", "C5-C6"),
 * which is all the client has, and are resolved to records here. An id the
 * catalogue does not know is an error rather than a silently dropped code.
 *
 * `displayTerm` and `catalogueRelease` are stamped from the concept as it
 * reads today, so an old procedure keeps printing the way it was coded even
 * after a later catalogue release rewords or retires that concept.
 *
 * Bookings and performed procedures keep their codes in different tables
 * (bookedProcedureCodes, procedureEncounterCodes) with the same fields and a
 * different owner field, so the table and owner are arguments. Everything
 * else - lookup, snapshots, the uncoded rule - is shared, so the two cannot
 * drift (specs/encounters/plan.md, "Coding the performed procedure").
 *
 * @param {Object} target
 * @param {string} target.collection - "bookedProcedureCodes" or
 *   "procedureEncounterCodes"
 * @param {string} target.ownerField - the relation to the owner: "procedure"
 *   or "encounter"
 * @param {Object} target.owner - the owning record
 */
function syncCodes(
    txApp,
    { collection: collectionName, ownerField, owner },
    codes,
) {
    if (!Array.isArray(codes)) {
        throw new BadRequestError("procedureCodes must be an array");
    }

    const existing = txApp.findRecordsByFilter(
        collectionName,
        `${ownerField} = {:owner}`,
        "",
        0,
        0,
        { owner: owner.id },
    );
    existing.forEach((record) => txApp.delete(record));

    const collection = txApp.findCollectionByNameOrId(collectionName);

    codes.forEach((code, index) => {
        let concept;
        try {
            concept = txApp.findFirstRecordByData(
                "procedureConcepts",
                "conceptId",
                code.conceptId,
            );
        } catch (err) {
            throw new BadRequestError(
                `Unknown procedure concept: ${code.conceptId}`,
            );
        }

        // A level code is only unique within a kind, so the concept says
        // which kind of level it takes.
        const levelKind = concept.getString("levelKind");
        const levels = (code.spinalLevels || []).map((levelCode) => {
            let level;
            try {
                level = txApp.findFirstRecordByFilter(
                    "spinalLevels",
                    "kind = {:kind} && code = {:code}",
                    { kind: levelKind, code: levelCode },
                );
            } catch (err) {
                throw new BadRequestError(
                    `Unknown ${levelKind || "spinal"} level: ${levelCode}`,
                );
            }
            return level;
        });
        const levelIds = levels.map((level) => level.id);

        // The rendered level list, frozen at coding time (spec section 6), so
        // an old note keeps its level text if the level vocabulary is later
        // revised. Ordered cranio-caudally by ordinal, canonical spelling.
        const spinalLevelsSnapshot = levels
            .slice()
            .sort((a, b) => a.getInt("ordinal") - b.getInt("ordinal"))
            .map((level) => level.getString("code"))
            .join(", ");

        const isUncoded = code.conceptId === UNCODED_CONCEPT_ID;

        const record = new Record(collection);
        record.set(ownerField, owner.id);
        record.set("concept", concept.id);
        record.set("freeText", code.freeText || "");
        record.set(
            "position",
            typeof code.position === "number" ? code.position : index,
        );
        record.set("laterality", code.laterality || "");
        record.set("revisionStatus", code.revisionStatus || "");
        record.set("priority", code.priority || "");
        record.set("intentOverride", code.intentOverride || "");
        if (code.stagedSequence !== null && code.stagedSequence !== undefined) {
            record.set("stagedSequence", code.stagedSequence);
        }
        record.set("spinalLevels", levelIds);
        record.set("spinalLevelsSnapshot", spinalLevelsSnapshot);
        record.set("catalogueRelease", concept.getString("catalogueRelease"));
        record.set(
            "displayTerm",
            isUncoded
                ? code.freeText || ""
                : concept.getString("preferredTerm"),
        );

        txApp.save(record);
    });
}

/** A booking's codes: syncCodes into bookedProcedureCodes. */
function syncProcedureCodes(txApp, procedureRecord, codes) {
    syncCodes(
        txApp,
        {
            collection: "bookedProcedureCodes",
            ownerField: "procedure",
            owner: procedureRecord,
        },
        codes,
    );
}

/**
 * A procedure's codes as one line, for the generated report.
 *
 * Mirrors describeProcedureCode in src/lib/procedure-codes.js - the report and
 * the screen have to name a procedure the same way. Kept deliberately narrow:
 * the report shows the term with its laterality and levels, which is what the
 * printed list needs to identify the operation.
 */
function describeProcedureCodes(app, procedureRecord) {
    const LATERALITY = {
        left: "Left",
        right: "Right",
        bilateral: "Bilateral",
        "not-applicable": "Not applicable",
    };

    const codes = app.findRecordsByFilter(
        "bookedProcedureCodes",
        "procedure = {:procedure}",
        "position",
        0,
        0,
        { procedure: procedureRecord.id },
    );

    const lines = codes.map((code) => {
        const term =
            code.getString("displayTerm") || code.getString("freeText");

        const qualifiers = [];
        const laterality = code.getString("laterality");
        if (laterality) {
            qualifiers.push(LATERALITY[laterality] || laterality);
        }

        // Prefer the snapshot taken at coding time; fall back to the live
        // relation for rows written before the column existed.
        const levelSnapshot = code.getString("spinalLevelsSnapshot");
        if (levelSnapshot) {
            levelSnapshot.split(", ").forEach((levelCode) => {
                if (levelCode) qualifiers.push(levelCode);
            });
        } else {
            app.expandRecord(code, ["spinalLevels"], null);
            (code.expandedAll("spinalLevels") || []).forEach((level) => {
                qualifiers.push(level.getString("code"));
            });
        }

        return qualifiers.length ? `${term} (${qualifiers.join(", ")})` : term;
    });

    return lines.join(" + ");
}

module.exports = {
    PROCEDURE_EXPAND,
    UNCODED_CONCEPT_ID,
    describeProcedureCodes,
    syncCodes,
    syncProcedureCodes,
};

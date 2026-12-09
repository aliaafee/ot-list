/// <reference path="../pb_data/types.d.ts" />

// A patient's record as a tree of encounters (specs/encounters/plan.md).
//
//   encounters               one row per encounter: patient, type, parent, times
//   admissionEncounters      detail rows, one per encounter of that type,
//   outpatientEncounters     linked back by a unique `encounter` field
//   procedureEncounters
//   procedureEncounterCodes  NSPC codes of a performed procedure, same fields
//                            as bookedProcedureCodes, owned by the encounter
//
// Every part of an encounter points at the `encounters` row, so one id reaches
// all of it. Which types may nest under which, and the time rules, live in the
// type registry in pb_hooks/encounters.js, not here.
//
// Rules: doctors and admins read; nobody writes through the collection API.
// Writes go through /api/encounters/* so an encounter, its detail row and its
// codes are written in one transaction, and the registry's rules are checked.
// Receptionists cannot read encounters at all. Nothing is deleted through the
// app (mistakes are marked entered in error), so no relation cascades.

const ENCOUNTERS_ID = "pbc_6001000001";
const OUTPATIENT_ID = "pbc_6001000002";
const ADMISSION_ID = "pbc_6001000003";
const PROCEDURE_ID = "pbc_6001000004";
const PROCEDURE_CODES_ID = "pbc_6001000005";

const PATIENTS_ID = "pbc_1820489269";
const SURGEONS_ID = "pbc_2837054619";
const USERS_ID = "_pb_users_auth_";
const BOOKED_PROCEDURES_ID = "pbc_1747635922";
const CONCEPTS_ID = "pbc_1509233874";
const SPINAL_LEVELS_ID = "pbc_2604117395";

const DOCTOR_OR_ADMIN =
  '@request.auth.id != "" && (\n  @request.auth.role = "doctor" ||\n  @request.auth.role = "admin"\n)';

const ENCOUNTER_TYPES = ["admission", "outpatient", "procedure"];

// Same vocabulary as bookedProcedures.anesthesia.
const ANESTHESIA = ["GA", "LA", "RA"];

// Same vocabularies as bookedProcedureCodes.
const LATERALITY = ["left", "right", "bilateral", "not-applicable"];
const REVISION_STATUS = ["primary", "revision"];
const PRIORITY = ["elective", "urgent", "emergency"];

const idField = {
  autogeneratePattern: "[a-z0-9]{15}",
  hidden: false,
  id: "text3208210256",
  max: 15,
  min: 15,
  name: "id",
  pattern: "^[a-z0-9]+$",
  presentable: false,
  primaryKey: true,
  required: true,
  system: true,
  type: "text",
};

const timestamps = [
  {
    hidden: false,
    id: "autodate2990389176",
    name: "created",
    onCreate: true,
    onUpdate: false,
    presentable: false,
    system: false,
    type: "autodate",
  },
  {
    hidden: false,
    id: "autodate3332085495",
    name: "updated",
    onCreate: true,
    onUpdate: true,
    presentable: false,
    system: false,
    type: "autodate",
  },
];

function text(id, name, { required = false } = {}) {
  return {
    autogeneratePattern: "",
    hidden: false,
    id: "text" + id,
    max: 0,
    min: 0,
    name,
    pattern: "",
    presentable: false,
    primaryKey: false,
    required,
    system: false,
    type: "text",
  };
}

function select(id, name, values, { required = false } = {}) {
  return {
    hidden: false,
    id: "select" + id,
    maxSelect: 1,
    name,
    presentable: false,
    required,
    system: false,
    type: "select",
    values,
  };
}

function bool(id, name) {
  return {
    hidden: false,
    id: "bool" + id,
    name,
    presentable: false,
    required: false,
    system: false,
    type: "bool",
  };
}

function number(id, name, { min = null } = {}) {
  return {
    hidden: false,
    id: "number" + id,
    max: null,
    min,
    name,
    onlyInt: true,
    presentable: false,
    required: false,
    system: false,
    type: "number",
  };
}

function date(id, name, { required = false } = {}) {
  return {
    hidden: false,
    id: "date" + id,
    max: "",
    min: "",
    name,
    presentable: false,
    required,
    system: false,
    type: "date",
  };
}

function relation(
  id,
  name,
  collectionId,
  { required = false, maxSelect = 1 } = {},
) {
  return {
    cascadeDelete: false,
    collectionId,
    hidden: false,
    id: "relation" + id,
    maxSelect,
    minSelect: 0,
    name,
    presentable: false,
    required,
    system: false,
    type: "relation",
  };
}

function closedCollection(id, name, fields, indexes) {
  return new Collection({
    id,
    name,
    type: "base",
    system: false,
    fields: [idField, ...fields, ...timestamps],
    indexes,
    listRule: DOCTOR_OR_ADMIN,
    viewRule: DOCTOR_OR_ADMIN,
    createRule: null,
    updateRule: null,
    deleteRule: null,
  });
}

// The detail table's link to its encounter: required, and unique so an
// encounter has at most one detail row.
function encounterLink(id) {
  return relation(id, "encounter", ENCOUNTERS_ID, { required: true });
}

migrate(
  (app) => {
    // `parent` points at this collection, so it is added after the first save.
    const encounters = closedCollection(
      ENCOUNTERS_ID,
      "encounters",
      [
        relation("6001000101", "patient", PATIENTS_ID, { required: true }),
        select("6001000102", "type", ENCOUNTER_TYPES, { required: true }),
        date("6001000104", "startedAt", { required: true }),
        date("6001000105", "endedAt"),
        relation("6001000106", "provider", SURGEONS_ID),
        text("6001000107", "remarks"),
        number("6001000108", "childCount", { min: 0 }),
        bool("6001000109", "enteredInError"),
        text("6001000110", "enteredInErrorReason"),
        relation("6001000111", "enteredInErrorBy", USERS_ID),
        date("6001000112", "enteredInErrorAt"),
        relation("6001000113", "creator", USERS_ID),
        relation("6001000114", "updater", USERS_ID),
      ],
      [],
    );
    app.save(encounters);

    encounters.fields.addAt(
      3,
      new Field(relation("6001000103", "parent", ENCOUNTERS_ID)),
    );
    encounters.indexes = [
      // A patient's top level (parent = '') and anything else by patient.
      "CREATE INDEX `idx_encounters_patient_parent` ON `encounters` (`patient`, `parent`, `startedAt`)",
      // A node's children, when it is expanded.
      "CREATE INDEX `idx_encounters_parent` ON `encounters` (`parent`, `startedAt`)",
      // A patient's open encounters of a type (one open admission).
      "CREATE INDEX `idx_encounters_open` ON `encounters` (`patient`, `type`, `endedAt`)",
    ];
    app.save(encounters);

    app.save(
      closedCollection(
        OUTPATIENT_ID,
        "outpatientEncounters",
        [
          encounterLink("6001000201"),
          // Always dayCase in this scope; new and followUp are kept for clinic
          // visits if they are ever recorded.
          select("6001000202", "visitType", ["new", "followUp", "dayCase"]),
          text("6001000203", "diagnosis"),
        ],
        [
          "CREATE UNIQUE INDEX `idx_outpatientEncounters_encounter` ON `outpatientEncounters` (`encounter`)",
        ],
      ),
    );

    app.save(
      closedCollection(
        ADMISSION_ID,
        "admissionEncounters",
        [
          encounterLink("6001000301"),
          select("6001000302", "admissionType", ["elective", "emergency"]),
          text("6001000303", "diagnosis"),
          text("6001000304", "ward"),
          text("6001000305", "bed"),
        ],
        [
          "CREATE UNIQUE INDEX `idx_admissionEncounters_encounter` ON `admissionEncounters` (`encounter`)",
        ],
      ),
    );

    // startedAt / endedAt on the encounter are into and out of the operating
    // room; incision and closure are separate fields, never a second meaning
    // of those. The operating surgeon is encounters.provider.
    //
    // bookedProcedure is not unique by index: an encounter marked entered in
    // error must not keep blocking its booking, and an index cannot see
    // enteredInError on the parent row. The route checks it instead.
    app.save(
      closedCollection(
        PROCEDURE_ID,
        "procedureEncounters",
        [
          encounterLink("6001000401"),
          relation("6001000402", "bookedProcedure", BOOKED_PROCEDURES_ID),
          date("6001000403", "incisionTime"),
          date("6001000404", "closureTime"),
          select("6001000405", "anesthesia", ANESTHESIA),
          text("6001000406", "assistants"),
          text("6001000407", "anesthetist"),
          text("6001000408", "scrubNurse"),
          text("6001000409", "preopDiagnosis"),
          text("6001000410", "postopDiagnosis"),
          text("6001000411", "findings"),
          text("6001000412", "steps"),
          text("6001000413", "implants"),
        ],
        [
          "CREATE UNIQUE INDEX `idx_procedureEncounters_encounter` ON `procedureEncounters` (`encounter`)",
          "CREATE INDEX `idx_procedureEncounters_booking` ON `procedureEncounters` (`bookedProcedure`)",
        ],
      ),
    );

    // The same fields as bookedProcedureCodes, owned by the encounter. Written
    // only by syncCodes in pb_hooks/procedure-codes.js. displayTerm,
    // spinalLevelsSnapshot and catalogueRelease are snapshots of coding time.
    app.save(
      closedCollection(
        PROCEDURE_CODES_ID,
        "procedureEncounterCodes",
        [
          relation("6001000501", "encounter", ENCOUNTERS_ID, {
            required: true,
          }),
          relation("6001000502", "concept", CONCEPTS_ID, { required: true }),
          text("6001000503", "freeText"),
          number("6001000504", "position"),
          select("6001000505", "laterality", LATERALITY),
          select("6001000506", "revisionStatus", REVISION_STATUS),
          select("6001000507", "priority", PRIORITY),
          number("6001000508", "stagedSequence"),
          text("6001000509", "intentOverride"),
          relation("6001000510", "spinalLevels", SPINAL_LEVELS_ID, {
            maxSelect: 52, // as bookedProcedureCodes: every level
          }),
          text("6001000511", "spinalLevelsSnapshot"),
          text("6001000512", "catalogueRelease"),
          text("6001000513", "displayTerm"),
        ],
        [
          "CREATE INDEX `idx_procedureEncounterCodes_order` ON `procedureEncounterCodes` (`encounter`, `position`)",
          "CREATE INDEX `idx_procedureEncounterCodes_concept` ON `procedureEncounterCodes` (`concept`)",
        ],
      ),
    );
  },
  (app) => {
    // Reverse dependency order: everything else points at encounters.
    for (const id of [
      PROCEDURE_CODES_ID,
      PROCEDURE_ID,
      ADMISSION_ID,
      OUTPATIENT_ID,
      ENCOUNTERS_ID,
    ]) {
      try {
        app.delete(app.findCollectionByNameOrId(id));
      } catch (err) {
        // Already gone - nothing to undo.
      }
    }
  },
);

/// <reference path="../pb_data/types.d.ts" />

// currentBeds: who is in which bed now, readable by every signed-in user.
//
// Encounters are read by doctors and admins only, but the bed is not clinical
// and everyone (receptionists included) needs it. The admission's detail row
// also holds the diagnosis, so instead of opening it this view exposes only
// the bed: one row per open, live admission, with the patient, ward, bed and
// when they were admitted. specs/encounters/README.md, "Beds for everyone".
//
// The id is the admission encounter's id. `patient` comes straight from the
// relation field, so it stays a relation and can be expanded.

const VIEW_ID = "pbc_6001000006";

const QUERY =
  "SELECT e.id, e.patient, a.ward, a.bed, e.startedAt AS admittedAt " +
  "FROM encounters e JOIN admissionEncounters a ON a.encounter = e.id " +
  "WHERE e.type = 'admission' AND (e.endedAt = '' OR e.endedAt IS NULL) " +
  "AND e.enteredInError = FALSE";

migrate(
  (app) => {
    const view = new Collection({
      id: VIEW_ID,
      name: "currentBeds",
      type: "view",
      viewQuery: QUERY,
      listRule: '@request.auth.id != ""',
      viewRule: '@request.auth.id != ""',
      createRule: null,
      updateRule: null,
      deleteRule: null,
    });
    app.save(view);
  },
  (app) => {
    app.delete(app.findCollectionByNameOrId(VIEW_ID));
  },
);

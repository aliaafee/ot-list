/// <reference path="../pb_data/types.d.ts" />

// A booking and what was actually done become separate records with the
// encounters work (specs/encounters). The booking tables are renamed so that
// "procedure" alone no longer has to mean the booking:
//
//   procedures      -> bookedProcedures
//   procedureCodes  -> bookedProcedureCodes   (beside procedureEncounterCodes)
//
// Only the names change. Collection ids stay, so every relation into or out of
// these collections is kept, and so is the `procedure` relation field on their
// child tables (and with it the `..._via_procedure` back-relation names).
// procedureChecklistItems, procedureComments and procedurePacStatuses keep
// their names: they belong to bookings only.
//
// Migrations before this one still name the old collections. They run before
// it on a fresh database, so they are left as they are.

const RENAMES = [
    { id: "pbc_1747635922", from: "procedures", to: "bookedProcedures" },
    { id: "pbc_3317842065", from: "procedureCodes", to: "bookedProcedureCodes" },
];

migrate(
    (app) => {
        RENAMES.forEach(({ id, to }) => {
            const collection = app.findCollectionByNameOrId(id);
            collection.name = to;
            app.save(collection);
        });
    },
    (app) => {
        RENAMES.forEach(({ id, from }) => {
            const collection = app.findCollectionByNameOrId(id);
            collection.name = from;
            app.save(collection);
        });
    },
);

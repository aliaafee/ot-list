# Encounters, and the booking tables renamed

Status: the data layer is implemented: both migrations, the type registry and
rules, the routes, the client wrappers and tests. No screen uses encounters
yet; see [What is not built yet](#what-is-not-built-yet).

This began as the plan for two changes, in this order:

1. Rename the `procedures` collection to `bookedProcedures`, and its codes table
   `procedureCodes` to `bookedProcedureCodes`.
2. Replace the draft encounters collections on the `encounters` branch with a
   corrected schema.

The renames go first so that the encounters migration can point
`procedureEncounters.bookedProcedure` at the collection under its final name.

---

## Part 1: rename `procedures` and `procedureCodes`

| Old name | New name | Collection id (unchanged) |
|---|---|---|
| `procedures` | `bookedProcedures` | `pbc_1747635922` |
| `procedureCodes` | `bookedProcedureCodes` | `pbc_3317842065` |

Names are camelCase, like every other collection here.

**Why rename the codes table.** Part 2 adds `procedureEncounterCodes` for what
was actually done. Beside it, a bare `procedureCodes` could mean the codes of
either kind of procedure. `bookedProcedureCodes` and `procedureEncounterCodes`
say which.

**Why not the other child tables.** `procedureChecklistItems`,
`procedureComments` and `procedurePacStatuses` belong only to bookings and have
no encounter counterpart, so their names are not ambiguous. They keep their
names. Rename one later only if an encounter version of it appears.

**What keeps its name:**

- The relation field `procedure` on all four child tables. Renaming it would
  change every back-relation expand and every filter for no gain.
- The JSON key `procedureCodes` in route request bodies and in client form
  state. It names the codes in a request, not a collection, and the client and
  server already agree on it.
- Function and file names (`syncProcedureCodes`, `procedure-codes.js`,
  `src/lib/procedure-codes.js`). They are about procedure codes in general.
- The seed migrations `*_seeded_procedureCodes_*`. They seed the catalogue
  tables, not `procedureCodes`, and their names are generated.

### What survives the rename unchanged

- **Relations.** The relations into `bookedProcedures` (the `procedure` field on
  the four child tables) and from `bookedProcedureCodes` (`concept`,
  `spinalLevels`) point at collection ids, so PocketBase keeps them.
- **Views.** No view query (`upcomingOtDays`, `activeSurgeons`, `otDayYears`,
  `otDayMonths`) reads either table.
- **Indexes.** PocketBase updates the table name in index definitions when the
  collection is renamed. The existing index names
  (`idx_procedureCodes_procedure_position`, `idx_procedureCodes_concept`) are
  left alone; a name is only a label.
- **Old migrations.** `1788009377_moved_procedureText_to_procedureCodes.js` and
  others find tables by their old names. On a fresh database they run before the
  rename, so they still work. Old migrations are not edited.
- **Collection rules** refer to fields, not to collection names.

### Migration

`pb/pb_migrations/1790700000_renamed_procedures_to_bookedProcedures.js`

```js
/// <reference path="../pb_data/types.d.ts" />
const RENAMES = [
    { id: "pbc_1747635922", from: "procedures", to: "bookedProcedures" },
    { id: "pbc_3317842065", from: "procedureCodes", to: "bookedProcedureCodes" },
];

migrate((app) => {
    RENAMES.forEach(({ id, to }) => {
        const collection = app.findCollectionByNameOrId(id);
        collection.name = to;
        app.save(collection);
    });
}, (app) => {
    RENAMES.forEach(({ id, from }) => {
        const collection = app.findCollectionByNameOrId(id);
        collection.name = from;
        app.save(collection);
    });
});
```

PocketBase renames the SQLite table when the collection is saved. Check on a
copy of a real database that the indexes on `bookedProcedureCodes` are still
present afterwards.

### Code that names the collections (all must change in the same commit)

For `procedures`:

| File | What changes |
|---|---|
| `pb/pb_hooks/transactions.pb.js` | about 10 `findRecordById` / `findCollectionByNameOrId` / `findRecordsByFilter` calls with `"procedures"` |
| `pb/pb_hooks/procedure-checklists.js` | `findRecordById("procedures", …)` (two calls) |
| `pb/pb_hooks/procedure-search.js` | `recordQuery`, `countRecords`, and every `[[procedures.x]]` in the raw SQL of `buildProcedureConditions` and the `orderBy` |
| `pb/pb_hooks/reports.js` | `recordQuery("procedures")` |
| `pb/pb_hooks/auto_tracking.pb.js` | the two hooks bound to `"procedures"` |
| `src/contexts/procedure-list-context.jsx` | `getFullList`, `subscribe`, `unsubscribe`, and the expand `procedures_via_patient` (becomes `bookedProcedures_via_patient`) |
| `src/components/ot-day-sidebar.jsx` | `subscribe` |
| `src/components/patient-procedures.jsx` | `getFullList` |
| `src/lib/ot-days.js` | `getFullList` |
| `mcp/server.js` | `getFullList` |
| `tests/hooks/procedure-search.test.js` | the expected SQL strings |

For `procedureCodes`:

| What | Where |
|---|---|
| The expand `procedureCodes_via_procedure` (12 occurrences), which becomes `bookedProcedureCodes_via_procedure` | the five shared expand strings (`procedure-list-context.jsx`, `pages/patients.jsx`, `PROCEDURE_EXPAND`, `SEARCH_EXPAND`, `SIDEBAR_PROCEDURE_EXPAND`) and the components that read `record.expand.procedureCodes_via_procedure`: `procedure-item/details.jsx`, `procedure-item/editor.jsx`, `forms/procedure-form.jsx`, `procedure-adder.jsx`, `ot-procedure-view.jsx`, `patient-procedures.jsx` |
| `"procedureCodes"` as a collection name (about 10) | `transactions.pb.js`, `procedure-codes.js` (`syncProcedureCodes`), `procedure-checklists.js`, `checklist-templates-io.js` |
| `{{procedureCodes}}`, `[[procedureCodes.procedure]]`, `[[procedureCodes.concept]]` | the coded-procedure filter in `procedure-search.js`, and its test |

Read the expanded data through one small helper, for example
`bookedCodes(record)` in `src/lib/procedure-codes.js`, rather than repeating
`record.expand?.bookedProcedureCodes_via_procedure` in every component. The
next rename then touches one line.

`src/components/title-bar.jsx` has `name: "procedures"`, but that is a route or
menu name, not the collection. It stays.

Final check, which must return nothing:

```
grep -rnE '"procedures"|\[\[procedures\.|procedures_via|"procedureCodes"|\{\{procedureCodes\}\}|\[\[procedureCodes\.|procedureCodes_via' src pb/pb_hooks mcp tests
```

### Deployment note

The client, the hooks and the migration must ship together. A client built
before the rename calls `/api/collections/procedures/...` and gets a 404 against
a renamed server. The release zip already bundles all three, so this only
matters for a browser tab left open across an upgrade. Reloading fixes it.
Doing both renames in one migration means one such break, not two.

### Docs

Update `CLAUDE.md` (data model diagram, the "Writes go through routes" rule, the
expand-string rule with its new string), `specs/checklists/README.md` and
`specs/procedure_codes/README.md` wherever they mean a collection rather than "a
procedure" or "a code" in general.

---

## Part 2: the encounters schema

### Problems in the draft on the `encounters` branch

1. The type tables had no link to their encounter: nothing tied an
   `encounterAdmission` row to its `ecounters` row.
2. The names `ecounters` and `ecounterProcedures` were misspelled, and the type
   tables were named inconsistently (`encounterAdmission`,
   `encounterOutpatient`, `ecounterProcedures`). They become `encounters`,
   `admissionEncounters`, `outpatientEncounters` and `procedureEncounters`.
3. Every API rule was `null`, so the client could not read anything.
4. The procedure record had no link to the booking it came from.
5. The performed procedure was free text (`procedureName`) with its own
   `laterality`, which lacked `bilateral`. It is now coded against NSPC like a
   booking: see "Coding the performed procedure" below. `anesthesia` used a
   different vocabulary (`general`/`local`/`regional`) from bookings
   (`GA`/`LA`/`RA`).
6. `patient`, `type` and `startedAt` were optional, though no encounter makes
   sense without them.
7. There were no indexes for the obvious queries: a patient's encounters by
   date, and an encounter's children.
8. The `follow_up` value was created and renamed in a second migration, which
   is churn.
9. The design did not say how the tree grows: which types may nest under which,
   or what happens to a mistaken entry. Both are settled below, by the type
   registry and by marking entries in error instead of deleting them.

### Migrations

The seven draft migrations (`1784714286` to `1784715000`) were on an unmerged
branch and in no release, so they were dropped rather than corrected: the
`encounters` branch was recreated from `main`, and the draft is kept only as the
local branch `encounters-draft`. A database that applied the drafts (none is
known) needs the four draft collections and their seven `_migrations` rows
removed by hand before the new migration runs.

The migration is
`pb/pb_migrations/1790700001_created_encounters.js`, timestamped after the
rename. Collection ids are fixed, following the `pbc_5001…` pattern of the
checklist migration, so that later migrations and hooks can name them. They are
listed with each table in [Final schema](#final-schema). Future types continue
the `pbc_6001…` sequence.

### The model: a patient's record is a tree of encounters

Everything recorded about a patient is an **encounter**: an admission, a day-case
visit, an operation, and later a progress note, a test, a report. Encounters nest
through `parent`, so a patient's record is a tree: an admission holds the
operations, notes and results that happened during it.

Each encounter is one row in `encounters`, holding what every encounter has
(patient, type, time, who, parent). A type that needs more fields has its own
**detail table**, `<type>Encounters`, with exactly one row per encounter,
linked by a unique `encounter` field. Anything else that belongs to an
encounter, such as NSPC codes, also points at the `encounters` row. **One id,
the `encounters` id, reaches every part of an encounter.**

Adding a type later is one migration (a new `type` value and, if needed, a
detail table) plus one entry in the type registry. The routes, the tree and the
rules do not change.

### The clinical workflow (the types in this scope)

1. **Booking, in OPD.** The case is added in the outpatient clinic as a
   `bookedProcedures` row, scheduled onto an OT list. The clinic visit is not
   recorded as an encounter (out of scope), and the booking links to no
   encounter.
2. **Arrival.** One of two things happens:
   - **Admitted patients:** an `admission` encounter is created when the
     patient arrives for admission. It stays open (`endedAt` empty) for the
     whole stay.
   - **Day cases:** an `outpatient` encounter (`visitType` `dayCase`) is created
     when the patient comes in for the procedure. It stays open while they are
     in the hospital.
3. **The operation.** When the procedure is done, a `procedure` encounter is
   created as a **child** of that admission or outpatient encounter, and the
   operation details and NSPC codes are entered. It may be linked by hand to its
   booking through `bookedProcedure`.
4. **Leaving.** The admission is closed on discharge, and the outpatient
   encounter when the day-case patient leaves, by entering `endedAt`.

**A day case that has to stay** (an unplanned admission after day surgery):
the outpatient encounter is closed and a new admission encounter is opened.
The procedure stays under the outpatient encounter, where it happened. The two
encounters are not linked to each other; both are top-level and adjacent in the
patient's tree. If that link is later needed, it is a new field, not a reuse of
`parent`.

Completing a booking does not create any encounter (see Decisions).

```
admission                       (admitted ......................... discharged)
  └ procedure                        (into OR ... incision ... closure ... out of OR)
  └ (later: notes, investigations, reports)

outpatient, dayCase             (arrives ........................... leaves)
  └ procedure                        (into OR ... incision ... closure ... out of OR)
```

### The type registry

`pb/pb_hooks/encounters.js` holds one entry per type. It is the only place the
types' differences are written down; the routes and the validation read it.

```js
const ENCOUNTER_TYPES = {
    admission: {
        detail: "admissionEncounters",
        parents: [],                        // top level only
        timing: "period",                   // has a start and an end
        withinParent: false,
        onePerPatientOpen: true,            // one open admission per patient
        codes: null,
        afterWrite: syncAdmissionBeds,      // the bed onto the OT list
    },
    outpatient: {
        detail: "outpatientEncounters",
        parents: [],
        timing: "period",
        withinParent: false,
        onePerPatientOpen: false,
        codes: null,
    },
    procedure: {
        detail: "procedureEncounters",
        parents: ["admission", "outpatient"],
        timing: "period",
        withinParent: true,                 // must happen during its parent
        onePerPatientOpen: false,
        codes: "procedureEncounterCodes",
        validateDetail: validateProcedureTimes,   // incision and closure order
    },
};
```

| Key | Meaning |
|---|---|
| `detail` | the detail table, or `null` if the type needs no fields beyond `encounters` |
| `parents` | the types it may sit under; empty means top level only |
| `timing` | `period` (start and end; open until `endedAt` is set) or `instant` (a moment; `endedAt` stays empty) |
| `withinParent` | whether its times must fall inside its parent's |
| `onePerPatientOpen` | whether a patient may have only one open encounter of this type |
| `codes` | the NSPC codes table, if the type is coded |
| `fields` | the detail fields a client may write; any other is refused |
| `validateDetail` | optional; checks the type's own detail fields against the encounter |
| `afterWrite` | optional; runs in the same transaction after a create or update, and when the encounter is unmarked from entered in error |

A future progress note, for example, would be
`{ detail: "noteEncounters", parents: ["admission", "outpatient", "procedure"], timing: "instant", withinParent: false, … }`.
`withinParent: false` because a discharge summary or a late operation note is
often written after its parent has closed.

The client keeps a copy of the display side of the registry (labels, which
form to show, what `provider` is called for each type) in
`src/lib/encounter-types.js`. The rules are enforced only on the server.

### Fields every encounter has

See [Final schema](#final-schema). Points worth stating:

- **`type` and `patient` never change** after creation.
- **`parent`** must be an encounter of the **same patient**, of a type the
  registry allows, and not marked entered in error. `parent` is set only when an
  encounter is created and never changes, and a new encounter has no children,
  so the tree cannot form a cycle and no cycle check is needed. Depth is limited
  only by the registry.
- **`provider`** is the clinician responsible for that encounter, and its label
  depends on the type: "Consultant" on an admission or outpatient encounter,
  "Operating surgeon" on a procedure.
- **`remarks`** is a short free-text comment on the encounter itself. It is
  deliberately not called `notes`: clinical notes will be encounters of their
  own, and the two must not be confused.
- **Open and closed** apply to `period` types only: open while `endedAt` is
  empty, closed once it is set. Closing is an update that sets `endedAt`; there
  is no status field to keep in step.

### Entered in error: nothing is deleted

A medical record must show that a wrong entry existed, so encounters are never
deleted through the app. A mistaken encounter is **marked entered in error**,
with a reason, by whom and when.

- An encounter marked in error stays in the database and keeps its children,
  detail row and codes.
- The tree hides it by default, with a "show entries in error" toggle.
- It cannot be marked while it has children that are not themselves marked.
  Children are marked first, deliberately, one by one.
- It is ignored by every rule that looks at other encounters: the
  within-parent check, the parent-closing check, one-open-admission and the
  one-encounter-per-booking check. A mistaken encounter therefore never blocks
  entering the correct one.
- Unmarking is allowed for admins only, through the same route. It re-runs the
  rules, and is refused while the encounter's parent is itself in error.
  Unmarking clears the reason, by whom and when: until edit history exists,
  only the current marking is kept.
- An encounter marked in error cannot be edited. Unmark it first.
- Marking decrements the parent's `childCount` and unmarking increments it, in
  the same transaction, so the count always means "children not in error".
- There is no delete route. The `deleteRule` on every encounter collection is
  `null`; a superuser can still remove test data in the admin UI.

Edits to an encounter are still allowed and record only the last `updater`.
Full edit history is a later change: a change-log table written by the routes.
Because the routes are the only write path, that can be added in one place.

### Coding the performed procedure

A performed procedure is coded against NSPC exactly as a booking is, in its own
table, `procedureEncounterCodes`. It has the same fields as
`bookedProcedureCodes`, except that its owner field is `encounter` (→
`encounters`, required) instead of `procedure`.

Why not reuse `bookedProcedureCodes`:

- `bookedProcedureCodes.procedure` is required, and a PocketBase relation cannot
  point at either of two collections.
- A change to `bookedProcedureCodes` triggers a checklist rebuild, and the
  search, report and checklist code all assume every row belongs to a booking.
  Keeping performed codes in their own table means none of that code changes.
- What was booked and what was done are separate records. The booking's codes
  are never rewritten to match the operation.

What is shared rather than copied:

- **The write.** `syncProcedureCodes` in `pb/pb_hooks/procedure-codes.js` is
  generalised to take the target collection and owner field, as
  `syncCodes(txApp, { collection, ownerField, owner }, codes)`.
  `syncProcedureCodes(txApp, record, codes)` stays as a one-line wrapper, so its
  callers do not change. Concept and level lookup, the snapshots
  (`displayTerm`, `spinalLevelsSnapshot`, `catalogueRelease`) and the
  `NSX-00000` free-text rule all stay in one place.
- **The picker.** The client reuses the existing code editor in
  `procedure-item/`. The guard against saving codes resolved against an
  unloaded catalogue applies here too.
- **The description.** `describeProcedureCode` in `src/lib/procedure-codes.js`
  names performed procedures the same way as booked ones.

There is no separate procedure name or laterality on `procedureEncounters`.
Laterality is per code, and an operation the catalogue does not cover is coded
`NSX-00000` with free text, as on bookings.

When `bookedProcedure` is set, the client may pre-fill the editor with the
booking's codes as a starting point. They are copied only when staff save; the
two sets are never linked.

### Reading the tree

PocketBase cannot expand a tree recursively, and once notes and results are
encounters a long admission may hold hundreds of them. So the tree is loaded a
level at a time:

1. **The patient's top level:** `encounters` where `patient = X && parent = ""`,
   newest first. Index `(patient, parent, startedAt)`.
2. **A node's children, when it is expanded:** `parent = Y`, by `startedAt`.
   Index `(parent, startedAt)`.

Each fetch expands the detail row and codes through the one encounter id:

```
admissionEncounters_via_encounter,outpatientEncounters_via_encounter,
procedureEncounters_via_encounter,procedureEncounters_via_encounter.bookedProcedure,
procedureEncounterCodes_via_encounter.concept,procedureEncounterCodes_via_encounter.spinalLevels
```

Keep this in one constant, `ENCOUNTER_EXPAND` in `src/lib/encounter-types.js`,
built from the registry so a new type adds its own detail table to it, and add
it to the list of repeated expand strings in CLAUDE.md.

Whether a node has children is shown without fetching them, from a
`childCount` the route keeps on the parent (see Final schema), so the tree can
draw an expand arrow only where there is something to expand.

Realtime: a component showing one patient's tree subscribes with
`{ filter: 'patient = "X"' }` passed to `subscribe` itself, per the
subscription rule in CLAUDE.md, and unsubscribes on unmount.

### Rules

| | list / view | create / update / delete |
|---|---|---|
| `encounters`, every detail table, `procedureEncounterCodes` | doctor or admin (below) | `null` (routes only) |

The list and view rule, the same string on every encounter collection:

```
@request.auth.id != "" && (
  @request.auth.role = "doctor" ||
  @request.auth.role = "admin"
)
```

**Receptionists cannot read encounters.** This differs from bookings, which
receptionists read. The rule is on the collections, so it holds for every way
of reading:

- **Lists and single records** return nothing, or 404, to a receptionist.
- **Expands** are filtered by the same rule, so a receptionist fetching a
  booking never sees an encounter through
  `procedureEncounters_via_bookedProcedure`.
- **Realtime** events are filtered by the list rule, so a receptionist's
  subscription receives nothing.
- **The client** hides every encounter view, tab and action from receptionists,
  so they do not see empty panels. That is presentation only; the collection
  rule is what protects the data.
- **Server-side reads** run as the app, not as the user, and bypass the rule.
  Any route or report that returns encounter data checks the role itself. A
  route that serves receptionists, such as the printable list or the All
  Procedures search, must not start including encounter fields.
- **The MCP server** signs in as a superuser and bypasses every rule. Before it
  exposes encounters, decide who may use it.

The rule applies to every encounter type, present and future. A later type that
receptionists should see (for example a day-case arrival time) needs its own
decision, and would need a per-type rule. The one exception so far is the
bed, which every user reads through a view ("Beds for everyone").

Writes go through routes, as with bookings, because an encounter, its detail
row and its codes are written together in one transaction, and the registry's
rules need other rows to check.

### Routes (in `transactions.pb.js`, doctor or admin only)

- `POST /api/encounters/create`: `{ encounter, detail?, codes? }`. Creates the
  encounter, its detail row (if the type has one) and its codes (if the type is
  coded) in one `runInTransaction`. Increments the parent's `childCount`.
  Stamps `creator`/`updater` itself, since `auto_tracking.pb.js` only sees
  collection API writes.
- `POST /api/encounters/update`: `{ id, encounter?, detail?, codes? }`, with
  only the fields that change. Cannot change `type`, `patient` or `parent`
  (they may be sent unchanged). Codes are replaced only when `codes` is
  present, so an edit to the remarks cannot wipe them.

Each route answers `{ success: true, encounter }` with the encounter expanded
by `encounterExpand()`. A field the type does not have is refused, not
ignored. The detail row expands as a single object, not a list, because the
unique index on its `encounter` field makes the back-relation one-to-one;
`encounterDetailOf` in `src/lib/encounter-types.js` reads either shape.
- `POST /api/encounters/mark-entered-in-error`: `{ id, reason }`, or
  `{ id, undo: true }` for an admin. See "Entered in error".
- `POST /api/encounters/record-operation`: `{ bookedProcedureId, encounter,
  detail?, codes? }`. Records the operation for a booking from the OT list.
  The procedure goes under the patient's open, live admission; else under
  their latest open outpatient encounter; else the route first creates an
  outpatient encounter for it (`visitType` `dayCase`, starting when the
  operation starts, its diagnosis taken from the booking), left open to be
  closed when the patient leaves. `parent` and `detail.bookedProcedure` are
  set by the route, not the client. Everything is one transaction, so a
  refused procedure (for example a booking already linked) leaves no day case
  behind. Answers `{ success, encounter, parentId, createdDayCase }`.
  The choice of parent is the pure `chooseOperationParent`.

Moving an encounter to a different parent is not offered. A procedure recorded
under the wrong admission is marked entered in error and recorded again under
the right one, which leaves a trace of the mistake.

Closing an encounter is `update` with `endedAt`. The client offers it as
"Discharge" on an admission and "Close visit" on an outpatient encounter.

### Beds on the OT list

Receptionists print the OT lists and cannot read encounters, yet the list
must show the bed a patient was admitted to. So the admission's bed is copied
onto the bookings: the admission's `afterWrite`, `syncAdmissionBeds`, writes
`bedLabel(ward, bed)` ("3B / 12", or whichever part is set) into
`bookedProcedures.bed` of the patient's non-removed bookings on OT days from
the later of the admission date and today, to the discharge date if there is
one (`bedWindow`). Dates are hospital dates (`hospitalDateOf`).

- It runs on admit, on every admission update (so "Move bed" and "Discharge"
  both apply), and on unmark from entered in error.
- Past OT days are never rewritten, so a list printed before a bed move still
  matches what is stored.
- Marking an admission entered in error does not clear the bed it wrote;
  the booking's bed is then corrected by hand, as before encounters existed.
- The booking's `bed` stays editable. An admission update overwrites it again
  within its window.
- Nothing in the booking carries encounter data beyond this text.

### Beds for everyone

Every user, receptionists included, may read who is in which bed. The bed is
not clinical, but the admission's detail row also holds the diagnosis, so
`admissionEncounters` stays closed. Instead the SQL view `currentBeds`
(`pbc_6001000006`, migration `1790700002_created_currentBeds.js`) exposes one
row per open, live admission and nothing else:

| Field | From |
|---|---|
| `id` | the admission encounter's id |
| `patient` | `encounters.patient` (a relation, so it expands) |
| `ward`, `bed` | `admissionEncounters` |
| `admittedAt` | `encounters.startedAt` |

Its list and view rules are any signed-in user. A discharged admission, or
one entered in error, drops out. A view sends no realtime events, so the
client re-fetches it every minute and on window focus (`useCurrentBeds`).
Adding a field to the view is a decision about what receptionists may read.

### Validation

A pure function in `pb/pb_hooks/encounters.js`,
`validateEncounter(registry, encounter, { existing, detail, hasCodes, parent, children, openOfSameType, booking, otherEncountersForBooking })`,
so it can be unit-tested (layer 2). It returns a list of messages, empty when
the encounter is valid; the route refuses with all of them at once. The route loads the other rows inside the
transaction and passes them in. Rules, all driven by the registry:

- The type exists, and `detail` and `codes` are present only if the registry
  gives the type a detail table or codes table.
- `startedAt` is set. For a `period` type, `endedAt`, when set, is not before
  `startedAt`. For an `instant` type, `endedAt` is empty.
- **Parent:** empty if the type's `parents` is empty; otherwise required, of an
  allowed type, of the same patient, and not in error.
- **Within parent** (types with `withinParent`): `startedAt` is not before the
  parent's `startedAt`; if the parent is closed, neither `startedAt` nor
  `endedAt` is after the parent's `endedAt`. The encounter can still be created
  or edited under a closed parent; only its times are checked.
- **Closing a parent:** setting or moving a parent's `endedAt`, or moving its
  `startedAt` later, is refused if any child with `withinParent`, not in error,
  would then fall outside it, or is a `period` still open (a patient cannot be
  discharged while still in the operating room).
- **One open per patient** (types with `onePerPatientOpen`): creating one, or
  reopening one by clearing `endedAt`, is refused while the patient has another
  open encounter of that type, not in error.
- **Type-specific detail rules** come from an optional `validateDetail`
  function in the type's registry entry, so the generic rules stay generic.
  The procedure's checks the order of its times:
  `startedAt ≤ incisionTime ≤ closureTime ≤ endedAt`, each comparison only when
  both values are set, and no `closureTime` without `incisionTime` (see Time).
- **Booking link:** `procedureEncounters.bookedProcedure`, when set, belongs to
  the same patient, and no other procedure encounter, not in error, points at
  it. This is checked in the route rather than by a unique index, because an
  index cannot ignore encounters marked in error.

### Time

`startedAt`, `endedAt`, `enteredInErrorAt`, and `incisionTime` and
`closureTime` on a procedure, are timestamps. Display them with
`hospitalTime` / `formatDateTime`, never as calendar dates.

What `startedAt` and `endedAt` mean is defined per type and shown as the field
labels:

| Type | `startedAt` | `endedAt` |
|---|---|---|
| `admission` | admitted | discharged |
| `outpatient` | arrived | left |
| `procedure` | patient brought into the operating room | patient taken out of the operating room |

A procedure also records, on `procedureEncounters`:

- `incisionTime`: the first incision.
- `closureTime`: the end of closure.

These are separate fields, never a second meaning of `startedAt` / `endedAt`.
Both are optional, so a procedure can be recorded before they are known, and
some procedures (for example a bedside or percutaneous one) may not have them.
When set, they must satisfy

```
startedAt ≤ incisionTime ≤ closureTime ≤ endedAt
```

where each comparison applies only if both values are set, and `closureTime`
cannot be set without `incisionTime`. The parent's window constrains
`startedAt` and `endedAt` only; the incision and closure lie inside those.

### Tests

- `tests/hooks/encounters.test.js` covers each validation rule, using a small
  registry literal built in the test, so a change to the real registry cannot
  change what a test asserts. Includes a procedure under a closed admission
  (allowed if its times fit), a discharge before the operation ended (refused),
  a second open admission (refused), a child under a parent in error (refused),
  an incision before the patient entered the room or a closure after they left
  (refused), a closure time without an incision time (refused), a procedure
  with neither (allowed),
  and an encounter marked
  in error that no longer blocks its replacement.
- One test checks the real registry for consistency: every `parents` entry is a
  known type, and every `detail` and `codes` table is named `<type>Encounters`
  and `<type>EncounterCodes`.
- A `syncCodes` test, with the fake app, shows that it writes the owner field it
  is given and that `syncProcedureCodes` still writes `procedure`.
- `tests/hooks/procedure-search.test.js` is updated for the rename.
- Layer 3, once it exists, covers that a receptionist can neither list, view,
  expand nor subscribe to any encounter collection, that direct writes to every
  encounter collection are refused, and that a failed detail or codes write rolls back
  the encounter row.

### Adding an encounter type

1. A migration that adds the value to `encounters.type` and, if the type has
   fields of its own, creates `<type>Encounters` (unique `encounter` relation,
   doctor-or-admin read rule, closed writes, the next `pbc_6001…` id).
2. An entry in `ENCOUNTER_TYPES` in `pb/pb_hooks/encounters.js`, with
   `validateDetail` if the type has rules of its own.
3. An entry in `ENCOUNTER_TYPES` in `src/lib/encounter-types.js` with its labels.
   `tests/client/lib/encounter-types.test.js` fails until the two match.
4. Tests for any new rule in `tests/hooks/encounters.test.js`.

The routes, the expand and the tree need no change.

---

## Final schema

System fields (`id`, `created`, `updated`) are on every collection and are not
repeated below.

### `bookedProcedures` (renamed from `procedures`, fields unchanged)

`patient` → patients, `diagnosis`, `procedure` (legacy text), `comorbids`,
`addedDate`, `addedBy` → surgeons, `order`, `duration`, `anesthesia`
(`LA`/`GA`/`RA`), `bed`, `removed`, `procedureDay` → otDays, `operatingRoom` →
operatingRooms, `remarks`, `requirements`, `pacStatus`, the checklist fields,
`creator`, `updater`.

Its child tables are `bookedProcedureCodes` (renamed from `procedureCodes`,
fields unchanged), `procedureChecklistItems`, `procedureComments` and
`procedurePacStatuses`. All four keep their `procedure` relation field.

A booking is the plan; a procedure encounter is what happened. Fields that
appear on both (anaesthesia, diagnosis, codes) are recorded separately on
purpose, and neither is ever updated to follow the other.

### `encounters` (`pbc_6001000001`)

| Field | Type | Required | Notes |
|---|---|---|---|
| `patient` | relation → `patients`, single | yes | never changes |
| `type` | select: `admission`, `outpatient`, `procedure` | yes | never changes; a new type adds a value |
| `parent` | relation → `encounters`, single | per registry | same patient; never changes |
| `startedAt` | date (timestamp) | yes | meaning per type, see Time |
| `endedAt` | date (timestamp) | no | `period` types: empty while open. `instant` types: always empty |
| `provider` | relation → `surgeons`, single | no | consultant, or operating surgeon on a procedure |
| `remarks` | text | no | a short comment, not a clinical note |
| `childCount` | number | no | children not in error; kept by the routes |
| `enteredInError` | bool | no | |
| `enteredInErrorReason` | text | when marked | |
| `enteredInErrorBy` | relation → `users`, single | when marked | |
| `enteredInErrorAt` | date (timestamp) | when marked | |
| `creator` | relation → `users`, single | no | set by the routes |
| `updater` | relation → `users`, single | no | set by the routes |

Indexes: `(patient, parent, startedAt)` for a patient's top level,
`(parent, startedAt)` for a node's children, `(patient, type, endedAt)` for
finding a patient's open admission.

### `outpatientEncounters` (`pbc_6001000002`)

| Field | Type | Required | Notes |
|---|---|---|---|
| `encounter` | relation → `encounters`, single | yes | unique |
| `visitType` | select: `new`, `followUp`, `dayCase` | no | always `dayCase` in this scope |
| `diagnosis` | text | no | |

### `admissionEncounters` (`pbc_6001000003`)

| Field | Type | Required | Notes |
|---|---|---|---|
| `encounter` | relation → `encounters`, single | yes | unique |
| `admissionType` | select: `elective`, `emergency` | no | |
| `diagnosis` | text | no | |
| `ward` | text | no | |
| `bed` | text | no | |

### `procedureEncounters` (`pbc_6001000004`)

| Field | Type | Required | Notes |
|---|---|---|---|
| `encounter` | relation → `encounters`, single | yes | unique |
| `bookedProcedure` | relation → `bookedProcedures`, single | no | the booking this was done from; one live procedure encounter per booking, checked by the route |
| `incisionTime` | date (timestamp) | no | first incision; not before `startedAt` |
| `closureTime` | date (timestamp) | no | end of closure; needs `incisionTime`; not after `endedAt` |
| `anesthesia` | select: `GA`, `LA`, `RA` | no | same vocabulary as `bookedProcedures` |
| `assistants` | text | no | free text for now |
| `anesthetist` | text | no | free text for now |
| `scrubNurse` | text | no | free text for now |
| `preopDiagnosis` | text | no | |
| `postopDiagnosis` | text | no | |
| `findings` | text | no | |
| `steps` | text | no | |
| `implants` | text | no | |

Index: `(bookedProcedure)`.

### `procedureEncounterCodes` (`pbc_6001000005`)

The same fields as `bookedProcedureCodes`, with `encounter` as the owner field.

| Field | Type | Required | Notes |
|---|---|---|---|
| `encounter` | relation → `encounters`, single | yes | a `procedure` encounter |
| `concept` | relation → `procedureConcepts`, single | yes | `NSX-00000` when uncoded |
| `freeText` | text | no | the text of an uncoded procedure |
| `position` | number | no | order within the procedure |
| `laterality` | select: `left`, `right`, `bilateral`, `not-applicable` | no | |
| `revisionStatus` | select: `primary`, `revision` | no | |
| `priority` | select: `elective`, `urgent`, `emergency` | no | |
| `stagedSequence` | number | no | |
| `intentOverride` | text | no | |
| `spinalLevels` | relation → `spinalLevels`, multiple | no | |
| `spinalLevelsSnapshot` | text | no | snapshot at coding time |
| `catalogueRelease` | text | no | snapshot at coding time |
| `displayTerm` | text | no | snapshot at coding time |

Indexes: `(encounter, position)`, `(concept)`.

No relation in the encounter tables cascades on delete: nothing is deleted
through the app, and a superuser removing test data should see what depends on
it.

### Relationships

```
patients ─┬ bookedProcedures ─┬ bookedProcedureCodes / procedureChecklistItems
          │        ▲           └ procedureComments / procedurePacStatuses
          │        │ bookedProcedure (optional)
          │        │
          └ encounters ◄─┬─ admissionEncounters        (1:1, by encounter)
             ▲     │     ├─ outpatientEncounters       (1:1, by encounter)
             └─────┘     ├─ procedureEncounters        (1:1, by encounter)
             parent      └─ procedureEncounterCodes    (many, by encounter)
                                 → procedureConcepts, spinalLevels
```

---

## Decisions

- **Everything is an encounter.** Admissions, day-case visits and operations
  now; notes, investigations and reports later, as new types. Each type is a
  registry entry plus, if needed, a `<type>Encounters` detail table.
- **One id per encounter.** Detail rows and codes point at the `encounters` row.
- **The type registry is the single statement of the rules** (allowed parents,
  timing, within-parent, one open per patient, codes), on the server.
- **Nothing is deleted.** Mistakes are marked entered in error and hidden by
  default.
- **Completing a booking does not create a procedure encounter.** Staff create
  procedure encounters themselves. Marking a booking complete (the
  `completed_procedures` branch) writes nothing to the encounters tables, and no
  hook or route may add that. `procedureEncounters.bookedProcedure` stays an
  optional link, set by hand when the encounter is recorded.
- **A performed procedure is coded against NSPC**, in its own table
  `procedureEncounterCodes`, through the same write function as bookings.
- **Table names put the type first:** `admissionEncounters`,
  `outpatientEncounters`, `procedureEncounters`, `procedureEncounterCodes`,
  alongside `encounters` and `bookedProcedures`. All camelCase.
- **OPD clinic visits are out of scope.** Bookings are made in OPD, but the
  visit is not recorded as an encounter, and `bookedProcedures` gets no
  encounter link. Outpatient encounters are day-case visits only. `visitType`
  keeps `new` and `followUp` for when clinic visits are recorded.
- **Receptionists cannot read encounters**, of any type. Encounter
  collections are readable by doctors and admins only, and server routes that
  serve receptionists never include encounter data.
- **Except the bed: all users can read it.** Through the `currentBeds` view,
  which carries the patient, ward, bed and admission time only, and through
  the bed copied onto bookings.
- **A procedure's `startedAt` / `endedAt` are into and out of the operating
  room.** Incision and closure are separate fields, `incisionTime` and
  `closureTime`, on `procedureEncounters`.
- **Closing means entering `endedAt`.** There is no status field.
- **The operating surgeon is `encounters.provider`.** The draft's separate
  `surgeon` field on the procedure table is dropped, so the same person is not
  recorded twice.
- **Theatre staff (`assistants`, `anesthetist`, `scrubNurse`) are free text for
  now.** They may become relations later; that would be a new migration that
  adds the relation fields beside the text ones.

## Open questions

None at present.

## Screens

All are for doctors and admins (`canReadEncounters`), except the bed list
on Inpatients. They read through `src/lib/encounter-types.js` and write through the
`api.js` wrappers, and stay live by subscribing with their filter.

- **Patient record**, `/patients/:patientId`, opened from "Open record" on the
  Patients page. The patient's encounters as a tree, loaded a level at a time.
  "Admit" and "New day case" at the top; on each node Edit, Discharge or
  Close visit, Move bed (admissions), "Add <child type>" and Mark entered in
  error (admins also Unmark). Entries in error are hidden unless
  "Show entries in error" is on. `?encounter=<id>` (`patientRecordPath`)
  opens the tree down to that encounter, by its chain of parents
  (`useEncounterPath`), and scrolls it into view, highlighted.
- **On the OT list**, in an expanded booking (`booking-encounter-actions.jsx`):
  "Admit", which opens the admission form with now as the start and the
  booking's bed offered (`admissionFromBooking`); once admitted, the admission
  time and bed with Move bed and Discharge. "Record operation", which opens
  the procedure form filled from the booking (`procedureFromBooking`: codes,
  anaesthesia, diagnosis) and calls `record-operation`; the form says whether
  it will go under the admission or create a day case. Once recorded,
  "Operation recorded" and "View operation", which opens the patient record
  at that procedure. And a link to the patient record. The buttons form a
  toolbar like the booking row's own.
- **Inpatients**, `/inpatients`, in the title bar for everyone. For doctors
  and admins: open live admissions, by bed, with days since admission,
  consultant, diagnosis, Move bed and Discharge; then open day cases with
  Close visit. For receptionists: bed, patient, admission time and days, from
  `currentBeds`, read-only.

Datetime inputs show and take hospital time (`toHospitalInput`,
`fromHospitalInput` in `src/utils/dates.jsx`), never the browser's zone.

## What is not built yet

- **Layer 3 tests.** Until they exist, the route behaviour (closed writes,
  receptionists reading nothing, roll-back, the rules against real rows) was
  checked by hand against a copy of a database.
- **Edit history** of encounters.
- **The MCP server** does not expose encounters; it signs in as a superuser,
  so who may use it must be decided first.

## Invariants

1. Every encounter has one `encounters` row; a type with a detail table has
   exactly one detail row, linked by a unique `encounter`. Codes point at the
   `encounters` row.
2. All writes to the encounter collections go through `/api/encounters/*`;
   every collection rule for create, update and delete is `null`.
3. Doctors and admins read encounters; receptionists read none, of any type.
   Server code that serves receptionists never returns encounter data. The
   exception is the bed: every user reads the open admissions' patient, ward,
   bed and admission time through `currentBeds`, and nothing more.
4. `type`, `patient` and `parent` never change after creation, so the tree has
   no cycles.
5. The type registry in `pb/pb_hooks/encounters.js` is the only statement of
   the rules. The client's copy holds display data and must match it.
6. Nothing is deleted through the app. A mistake is marked entered in error,
   children before parents, and is ignored by every rule.
7. A child with `withinParent` lies inside its parent's times; a parent cannot
   close before such a child ends.
8. A procedure runs `startedAt ≤ incisionTime ≤ closureTime ≤ endedAt`, where
   set; `startedAt`/`endedAt` are into and out of the operating room.
9. A patient has at most one open, live admission.
10. A booking is linked to at most one live procedure encounter, and only by
    hand. Completing a booking creates no encounter.
11. A booking and its procedure encounter are separate records. Neither is
    updated to follow the other; code snapshots are never refreshed. The one
    exception is `bookedProcedures.bed`, which mirrors the open admission's
    bed on present and future OT days ("Beds on the OT list").
12. `childCount` counts live children, kept by the routes.

## File index

| File | Role |
|---|---|
| [`pb/pb_migrations/1790700000_renamed_procedures_to_bookedProcedures.js`](../../pb/pb_migrations/1790700000_renamed_procedures_to_bookedProcedures.js) | Renames `procedures` and `procedureCodes`. |
| [`pb/pb_migrations/1790700001_created_encounters.js`](../../pb/pb_migrations/1790700001_created_encounters.js) | The five encounter collections, their rules and indexes. |
| [`pb/pb_migrations/1790700002_created_currentBeds.js`](../../pb/pb_migrations/1790700002_created_currentBeds.js) | The `currentBeds` view, readable by every user. |
| [`pb/pb_hooks/encounters.js`](../../pb/pb_hooks/encounters.js) | Type registry, `validateEncounter`, `validateMarkInError`, the writes, `recordOperation`, `syncAdmissionBeds`, `encounterExpand`. |
| [`pb/pb_hooks/app-settings.js`](../../pb/pb_hooks/app-settings.js) | `hospitalDateOf`, the hospital date of a stored timestamp. |
| [`pb/pb_hooks/transactions.pb.js`](../../pb/pb_hooks/transactions.pb.js) | The four `/api/encounters/*` routes. |
| [`pb/pb_hooks/procedure-codes.js`](../../pb/pb_hooks/procedure-codes.js) | `syncCodes`, shared by bookings and procedure encounters. |
| [`src/lib/encounter-types.js`](../../src/lib/encounter-types.js) | Display registry, `ENCOUNTER_EXPAND`, tree filters, readers. |
| [`src/lib/api.js`](../../src/lib/api.js) | `createEncounter`, `updateEncounter`, `markEncounterEnteredInError`, `unmarkEncounterEnteredInError`, `recordOperation`. |
| [`src/utils/dates.jsx`](../../src/utils/dates.jsx) | `toHospitalInput`, `fromHospitalInput`, `hospitalNowInput`. |
| [`src/pages/patient-record.jsx`](../../src/pages/patient-record.jsx) | The patient record page. |
| [`src/pages/inpatients.jsx`](../../src/pages/inpatients.jsx) | The inpatients list, and the read-only bed list for receptionists. |
| [`src/components/encounters/`](../../src/components/encounters/) | The tree, the form, the summary, the OT list actions, the live-list hooks. |
| [`src/modals/encounter-form-modal.jsx`](../../src/modals/encounter-form-modal.jsx), [`encounter-small-modals.jsx`](../../src/modals/encounter-small-modals.jsx) | The encounter form; Discharge / Close visit, Move bed, Mark entered in error. |
| [`src/components/date-time-field.jsx`](../../src/components/date-time-field.jsx) | A datetime input in hospital time. |
| [`tests/hooks/app-settings.test.js`](../../tests/hooks/app-settings.test.js) | `hospitalDateOf`. |
| [`tests/hooks/encounters.test.js`](../../tests/hooks/encounters.test.js) | Every rule, against a test registry; the real registry's conventions. |
| [`tests/hooks/procedure-codes.test.js`](../../tests/hooks/procedure-codes.test.js) | `syncCodes` and the booking wrapper. |
| [`tests/client/lib/encounter-types.test.js`](../../tests/client/lib/encounter-types.test.js) | The client registry matches the server's; readers and filters. |

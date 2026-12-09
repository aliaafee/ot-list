import FormField from "@/components/form-field";
import FormListField from "@/components/form-list-field";
import DateTimeField from "@/components/date-time-field";
import { ENCOUNTER_TYPES } from "@/lib/encounter-types";

/**
 * EncounterForm - the fields of one encounter: those every encounter has,
 * then its type's own section from DETAIL_SECTIONS.
 *
 * Adding an encounter type adds a section here (and a summary in
 * encounter-summary.jsx); see specs/encounters/README.md, "Adding an
 * encounter type".
 *
 * @param {string} type
 * @param {Object} value - { encounter: {...}, detail: {...}, codes }
 *   `codes` is the code picker's entries, or null while the catalogue is
 *   still loading (the picker is then disabled, so stored codes cannot be
 *   saved over with nothing).
 * @param {function} onChange - called with the whole new value
 * @param {Object[]} surgeons
 * @param {boolean} [showEnd] - show the end time (an Admit form leaves it out)
 */
export default function EncounterForm({
    type,
    value,
    onChange,
    surgeons = [],
    showEnd = true,
}) {
    const def = ENCOUNTER_TYPES[type];
    const Section = DETAIL_SECTIONS[type];

    const setEncounter = (name, fieldValue) =>
        onChange({
            ...value,
            encounter: { ...value.encounter, [name]: fieldValue },
        });
    const setDetail = (name, fieldValue) =>
        onChange({ ...value, detail: { ...value.detail, [name]: fieldValue } });
    const onDetailInput = (e) => setDetail(e.target.name, e.target.value);

    return (
        <form
            className="grid grid-cols-1 md:grid-cols-4 gap-2"
            onSubmit={(e) => e.preventDefault()}
        >
            <DateTimeField
                label={def.startLabel}
                value={value.encounter.startedAt}
                onChange={(v) => setEncounter("startedAt", v)}
                className="md:col-span-2"
            />
            {showEnd && def.timing === "period" ? (
                <DateTimeField
                    label={def.endLabel}
                    value={value.encounter.endedAt}
                    onChange={(v) => setEncounter("endedAt", v)}
                    className="md:col-span-2"
                />
            ) : (
                <div className="hidden md:block md:col-span-2" />
            )}
            <FormField
                label={def.providerLabel}
                name="provider"
                type="select"
                value={value.encounter.provider || ""}
                onChange={(e) => setEncounter("provider", e.target.value)}
                className="md:col-span-2"
            >
                <option value="">{def.providerLabel}</option>
                {surgeons.map((s) => (
                    <option key={s.id} value={s.id}>
                        {s.name}
                    </option>
                ))}
            </FormField>
            {Section && (
                <Section
                    detail={value.detail}
                    onInput={onDetailInput}
                    setDetail={setDetail}
                    codes={value.codes}
                    onCodesChange={(codes) => onChange({ ...value, codes })}
                />
            )}
            <FormField
                label="Remarks"
                name="remarks"
                value={value.encounter.remarks || ""}
                onChange={(e) => setEncounter("remarks", e.target.value)}
                className="md:col-span-4"
            />
        </form>
    );
}

function AdmissionSection({ detail, onInput }) {
    return (
        <>
            <FormField
                label="Admission"
                name="admissionType"
                type="select"
                value={detail.admissionType || ""}
                onChange={onInput}
                className="md:col-span-2"
            >
                <option value="">Admission type</option>
                <option value="elective">Elective</option>
                <option value="emergency">Emergency</option>
            </FormField>
            <FormField
                label="Ward"
                name="ward"
                value={detail.ward || ""}
                onChange={onInput}
                className="md:col-span-2"
            />
            <FormField
                label="Bed"
                name="bed"
                value={detail.bed || ""}
                onChange={onInput}
                className="md:col-span-2"
            />
            <FormField
                label="Diagnosis"
                name="diagnosis"
                value={detail.diagnosis || ""}
                onChange={onInput}
                className="md:col-span-4"
            />
        </>
    );
}

function OutpatientSection({ detail, onInput }) {
    return (
        <>
            <FormField
                label="Visit"
                name="visitType"
                type="select"
                value={detail.visitType || ""}
                onChange={onInput}
                className="md:col-span-2"
            >
                <option value="dayCase">Day case</option>
                <option value="new">New</option>
                <option value="followUp">Follow-up</option>
            </FormField>
            <FormField
                label="Diagnosis"
                name="diagnosis"
                value={detail.diagnosis || ""}
                onChange={onInput}
                className="md:col-span-4"
            />
        </>
    );
}

function ProcedureSection({
    detail,
    onInput,
    setDetail,
    codes,
    onCodesChange,
}) {
    return (
        <>
            <DateTimeField
                label="Incision"
                value={detail.incisionTime || ""}
                onChange={(v) => setDetail("incisionTime", v)}
                className="md:col-span-2"
            />
            <DateTimeField
                label="Closure"
                value={detail.closureTime || ""}
                onChange={(v) => setDetail("closureTime", v)}
                className="md:col-span-2"
            />
            <FormListField
                type="procedure-code"
                label={
                    codes === null
                        ? "Procedure (loading catalogue...)"
                        : "Procedure"
                }
                name="codes"
                value={codes ?? []}
                onChange={(e) => onCodesChange(e.target.value)}
                disabled={codes === null}
                className="md:col-span-4"
            />
            <FormField
                label="Anesthesia"
                name="anesthesia"
                type="select"
                value={detail.anesthesia || ""}
                onChange={onInput}
                className="md:col-span-1"
            >
                <option value="">Anesthesia</option>
                <option value="GA">GA</option>
                <option value="LA">LA</option>
                <option value="RA">RA</option>
            </FormField>
            <FormField
                label="Anesthetist"
                name="anesthetist"
                value={detail.anesthetist || ""}
                onChange={onInput}
                className="md:col-span-3"
            />
            <FormField
                label="Assistants"
                name="assistants"
                value={detail.assistants || ""}
                onChange={onInput}
                className="md:col-span-2"
            />
            <FormField
                label="Scrub nurse"
                name="scrubNurse"
                value={detail.scrubNurse || ""}
                onChange={onInput}
                className="md:col-span-2"
            />
            <FormField
                label="Pre-op diagnosis"
                name="preopDiagnosis"
                value={detail.preopDiagnosis || ""}
                onChange={onInput}
                className="md:col-span-2"
            />
            <FormField
                label="Post-op diagnosis"
                name="postopDiagnosis"
                value={detail.postopDiagnosis || ""}
                onChange={onInput}
                className="md:col-span-2"
            />
            <FormField
                label="Findings"
                name="findings"
                type="textarea"
                value={detail.findings || ""}
                onChange={onInput}
                className="md:col-span-4"
            />
            <FormField
                label="Steps"
                name="steps"
                type="textarea"
                value={detail.steps || ""}
                onChange={onInput}
                className="md:col-span-4"
            />
            <FormField
                label="Implants"
                name="implants"
                value={detail.implants || ""}
                onChange={onInput}
                className="md:col-span-4"
            />
        </>
    );
}

/** Each type's own fields, keyed by type. */
const DETAIL_SECTIONS = {
    admission: AdmissionSection,
    outpatient: OutpatientSection,
    procedure: ProcedureSection,
};

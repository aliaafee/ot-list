import LabelValue from "@/components/label-value";
import {
    ENCOUNTER_TYPES,
    bedLabel,
    encounterCodeRecordsOf,
    encounterDetailOf,
} from "@/lib/encounter-types";
import { describeProcedureCode } from "@/lib/procedure-codes";
import { formatDateTime } from "@/utils/dates";

/**
 * EncounterSummary - what is recorded on one encounter: its times with the
 * type's labels, its provider, and its type's own fields from
 * SUMMARY_SECTIONS. Read-only.
 */
export default function EncounterSummary({ encounter }) {
    const def = ENCOUNTER_TYPES[encounter.type];
    const detail = encounterDetailOf(encounter) ?? {};
    const Section = SUMMARY_SECTIONS[encounter.type];

    return (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-sm">
            <LabelValue
                label={def?.startLabel ?? "Started"}
                value={formatDateTime(encounter.startedAt)}
            />
            <LabelValue
                label={def?.endLabel ?? "Ended"}
                value={
                    encounter.endedAt ? formatDateTime(encounter.endedAt) : ""
                }
                blank={def?.timing === "period" ? "Open" : undefined}
            />
            <LabelValue
                label={def?.providerLabel ?? "Provider"}
                value={encounter.expand?.provider?.name}
                className="col-span-2"
            />
            {Section && <Section encounter={encounter} detail={detail} />}
            {encounter.remarks && (
                <LabelValue
                    label="Remarks"
                    value={encounter.remarks}
                    className="col-span-2 md:col-span-4"
                />
            )}
            {encounter.enteredInError && (
                <LabelValue
                    label="Entered in error"
                    value={`${encounter.enteredInErrorReason} (${formatDateTime(encounter.enteredInErrorAt)})`}
                    className="col-span-2 md:col-span-4 text-red-700"
                />
            )}
        </div>
    );
}

function AdmissionSummary({ detail }) {
    return (
        <>
            <LabelValue label="Bed" value={bedLabel(detail.ward, detail.bed)} />
            <LabelValue
                label="Admission"
                value={
                    detail.admissionType === "emergency"
                        ? "Emergency"
                        : detail.admissionType === "elective"
                          ? "Elective"
                          : ""
                }
            />
            <LabelValue
                label="Diagnosis"
                value={detail.diagnosis}
                className="col-span-2"
            />
        </>
    );
}

const VISIT_TYPES = { dayCase: "Day case", new: "New", followUp: "Follow-up" };

function OutpatientSummary({ detail }) {
    return (
        <>
            <LabelValue label="Visit" value={VISIT_TYPES[detail.visitType]} />
            <LabelValue
                label="Diagnosis"
                value={detail.diagnosis}
                className="col-span-1 md:col-span-3"
            />
        </>
    );
}

function ProcedureSummary({ encounter, detail }) {
    const codes = encounterCodeRecordsOf(encounter);
    return (
        <>
            <LabelValue
                label="Procedure"
                value={
                    codes.length ? (
                        <ul>
                            {codes.map((code) => (
                                <li key={code.id}>
                                    {describeProcedureCode(code)}
                                </li>
                            ))}
                        </ul>
                    ) : (
                        ""
                    )
                }
                className="col-span-2 md:col-span-4"
            />
            <LabelValue
                label="Incision"
                value={
                    detail.incisionTime
                        ? formatDateTime(detail.incisionTime)
                        : ""
                }
            />
            <LabelValue
                label="Closure"
                value={
                    detail.closureTime ? formatDateTime(detail.closureTime) : ""
                }
            />
            <LabelValue label="Anesthesia" value={detail.anesthesia} />
            <LabelValue label="Anesthetist" value={detail.anesthetist} />
            <LabelValue
                label="Assistants"
                value={detail.assistants}
                className="col-span-2"
            />
            <LabelValue
                label="Scrub nurse"
                value={detail.scrubNurse}
                className="col-span-2"
            />
            <LabelValue
                label="Pre-op diagnosis"
                value={detail.preopDiagnosis}
                className="col-span-2"
            />
            <LabelValue
                label="Post-op diagnosis"
                value={detail.postopDiagnosis}
                className="col-span-2"
            />
            <LabelValue
                label="Findings"
                value={detail.findings}
                className="col-span-2 md:col-span-4 whitespace-pre-wrap"
            />
            <LabelValue
                label="Steps"
                value={detail.steps}
                className="col-span-2 md:col-span-4 whitespace-pre-wrap"
            />
            <LabelValue
                label="Implants"
                value={detail.implants}
                className="col-span-2 md:col-span-4"
            />
            {detail.expand?.bookedProcedure && (
                <LabelValue
                    label="Booking"
                    value="Recorded from an OT list booking"
                    className="col-span-2 md:col-span-4"
                />
            )}
        </>
    );
}

/** Each type's own fields, keyed by type. */
const SUMMARY_SECTIONS = {
    admission: AdmissionSummary,
    outpatient: OutpatientSummary,
    procedure: ProcedureSummary,
};

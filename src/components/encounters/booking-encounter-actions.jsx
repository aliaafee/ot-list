import { useState } from "react";
import { Link } from "react-router";
import { BedIcon, ClipboardListIcon, ScissorsIcon } from "lucide-react";

import Button from "@/components/button";
import EncounterFormModal from "@/modals/encounter-form-modal";
import {
    CloseEncounterModal,
    MoveBedModal,
} from "@/modals/encounter-small-modals";
import { useBookingOperation, useOpenStays } from "./use-encounters";
import { useAuth } from "@/contexts/auth-context";
import { api } from "@/lib/api";
import {
    admissionFromBooking,
    bedLabel,
    canReadEncounters,
    encounterDetailOf,
    procedureFromBooking,
} from "@/lib/encounter-types";
import { procedureCodeRecordsOf } from "@/lib/procedure-codes";
import { formatDateTime } from "@/utils/dates";

/**
 * BookingEncounterActions - on an expanded booking in the OT list, what has
 * happened to the case (specs/encounters/README.md, "Screens"):
 *
 *   Admit / Admitted · bed, with Move bed and Discharge
 *   Record operation / Operation recorded
 *   a link to the patient's record
 *
 * Nothing is recorded until staff save a form: completing a booking creates
 * no encounter. Shown to doctors and admins only; receptionists cannot read
 * encounters, and see the admitted bed through the booking's own bed field,
 * which the server keeps in step.
 */
export default function BookingEncounterActions({ procedure }) {
    const { user, canEdit } = useAuth();
    if (!canReadEncounters(user?.role) || !procedure?.patient) return null;
    return <Actions procedure={procedure} canEdit={canEdit} />;
}

function Actions({ procedure, canEdit }) {
    const { items: stays } = useOpenStays(procedure.patient);
    const { operation } = useBookingOperation(procedure.id, procedure.patient);
    const [modal, setModal] = useState(null);
    const close = () => setModal(null);

    const admission = stays.find((s) => s.type === "admission");
    const dayCase = stays.find((s) => s.type === "outpatient");
    const admissionDetail = encounterDetailOf(admission) ?? {};
    const operationEncounter = operation?.expand?.encounter;

    const parentNote = admission
        ? `Recorded under the admission of ${formatDateTime(admission.startedAt)}.`
        : dayCase
          ? `Recorded under the day case of ${formatDateTime(dayCase.startedAt)}.`
          : "The patient is not admitted: a day case will be recorded for this visit, starting when the patient entered the operating room. Close it when the patient leaves.";

    return (
        <div className="flex flex-wrap items-center gap-2 px-2 py-1 text-sm bg-blue-50 border-y border-blue-100">
            {admission ? (
                <>
                    <BedIcon width={16} height={16} />
                    <span>
                        Admitted {formatDateTime(admission.startedAt)}
                        {bedLabel(admissionDetail.ward, admissionDetail.bed) &&
                            ` · ${bedLabel(admissionDetail.ward, admissionDetail.bed)}`}
                    </span>
                    {canEdit && (
                        <>
                            <Button
                                size="xs"
                                variant="secondary"
                                onClick={() => setModal("move")}
                            >
                                Move bed
                            </Button>
                            <Button
                                size="xs"
                                variant="secondary"
                                onClick={() => setModal("discharge")}
                            >
                                Discharge
                            </Button>
                        </>
                    )}
                </>
            ) : (
                canEdit &&
                !procedure.removed && (
                    <Button size="xs" onClick={() => setModal("admit")}>
                        <BedIcon width={14} height={14} className="mr-1" />
                        Admit
                    </Button>
                )
            )}

            <span className="mx-1 text-gray-300">|</span>

            {operationEncounter ? (
                <span>
                    <ScissorsIcon
                        width={14}
                        height={14}
                        className="inline mr-1"
                    />
                    Operation recorded{" "}
                    {formatDateTime(operationEncounter.startedAt)}
                </span>
            ) : (
                canEdit &&
                !procedure.removed && (
                    <Button size="xs" onClick={() => setModal("operation")}>
                        <ScissorsIcon width={14} height={14} className="mr-1" />
                        Record operation
                    </Button>
                )
            )}

            <Link
                to={`/patients/${procedure.patient}`}
                className="ml-auto flex items-center gap-1 text-blue-700 hover:underline"
            >
                <ClipboardListIcon width={14} height={14} />
                Patient record
            </Link>

            {modal === "admit" && (
                <EncounterFormModal
                    type="admission"
                    title="Admit"
                    okLabel="Admit"
                    note="The bed is shown on this patient's bookings from today on, on screen and on the printed list."
                    initial={{
                        ...admissionFromBooking(procedure),
                        encounter: {
                            ...admissionFromBooking(procedure).encounter,
                            startedAt: new Date().toISOString(),
                        },
                    }}
                    showEnd={false}
                    onSubmit={({ encounter, detail }) =>
                        api.createEncounter(
                            {
                                ...encounter,
                                patient: procedure.patient,
                                type: "admission",
                            },
                            detail,
                        )
                    }
                    onDone={close}
                    onCancel={close}
                />
            )}
            {modal === "operation" && (
                <EncounterFormModal
                    type="procedure"
                    title="Record operation"
                    okLabel="Record"
                    note={parentNote}
                    initial={procedureFromBooking(procedure)}
                    codeRecords={procedureCodeRecordsOf(procedure)}
                    onSubmit={({ encounter, detail, codes }) =>
                        api.recordOperation(
                            procedure.id,
                            encounter,
                            detail,
                            codes,
                        )
                    }
                    onDone={close}
                    onCancel={close}
                />
            )}
            {modal === "move" && admission && (
                <MoveBedModal
                    admission={admission}
                    onDone={close}
                    onCancel={close}
                />
            )}
            {modal === "discharge" && admission && (
                <CloseEncounterModal
                    encounter={admission}
                    onDone={close}
                    onCancel={close}
                />
            )}
        </div>
    );
}

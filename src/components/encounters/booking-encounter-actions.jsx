import { useState } from "react";
import {
    ArrowRightLeftIcon,
    BedIcon,
    ClipboardListIcon,
    FileTextIcon,
    LogOutIcon,
    ScissorsIcon,
} from "lucide-react";

import {
    ToolBar,
    ToolBarButton,
    ToolBarButtonLabel,
    ToolBarLink,
} from "@/components/toolbar";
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
    patientRecordPath,
    procedureFromBooking,
} from "@/lib/encounter-types";
import { procedureCodeRecordsOf } from "@/lib/procedure-codes";
import { formatDateTime } from "@/utils/dates";

/**
 * BookingEncounterActions - on an expanded booking in the OT list, what has
 * happened to the case (specs/encounters/README.md, "Screens"):
 *
 *   Admit / Admitted · bed, with Move bed and Discharge
 *   Record operation / Operation recorded, with View operation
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

    const bed = bedLabel(admissionDetail.ward, admissionDetail.bed);
    const editable = canEdit && !procedure.removed;

    return (
        <>
            <ToolBar className="flex-wrap bg-gray-200">
                {admission ? (
                    <>
                        <ToolBarStatus title="Admitted">
                            <BedIcon width={16} height={16} />
                            Admitted {formatDateTime(admission.startedAt)}
                            {bed && (
                                <span className="font-medium">· {bed}</span>
                            )}
                        </ToolBarStatus>
                        {canEdit && (
                            <>
                                <ToolBarButton
                                    title="Move to another bed"
                                    onClick={() => setModal("move")}
                                >
                                    <ArrowRightLeftIcon
                                        width={16}
                                        height={16}
                                    />
                                    <ToolBarButtonLabel>
                                        Move bed
                                    </ToolBarButtonLabel>
                                </ToolBarButton>
                                <ToolBarButton
                                    title="Discharge"
                                    onClick={() => setModal("discharge")}
                                >
                                    <LogOutIcon width={16} height={16} />
                                    <ToolBarButtonLabel>
                                        Discharge
                                    </ToolBarButtonLabel>
                                </ToolBarButton>
                            </>
                        )}
                    </>
                ) : (
                    editable && (
                        <ToolBarButton
                            title="Admit the patient"
                            onClick={() => setModal("admit")}
                        >
                            <BedIcon width={16} height={16} />
                            <ToolBarButtonLabel>Admit</ToolBarButtonLabel>
                        </ToolBarButton>
                    )
                )}

                {operationEncounter ? (
                    <ToolBarStatus title="Operation recorded">
                        <ScissorsIcon width={16} height={16} />
                        Operation recorded{" "}
                        {formatDateTime(operationEncounter.startedAt)}
                    </ToolBarStatus>
                ) : (
                    editable && (
                        <ToolBarButton
                            title="Record the operation"
                            onClick={() => setModal("operation")}
                        >
                            <ScissorsIcon width={16} height={16} />
                            <ToolBarButtonLabel>
                                Record operation
                            </ToolBarButtonLabel>
                        </ToolBarButton>
                    )
                )}
                {operationEncounter && (
                    <ToolBarLink
                        title="Open the operation in the patient's record"
                        to={patientRecordPath(
                            procedure.patient,
                            operationEncounter.id,
                        )}
                    >
                        <FileTextIcon width={16} height={16} />
                        <ToolBarButtonLabel>View operation</ToolBarButtonLabel>
                    </ToolBarLink>
                )}

                <ToolBarLink
                    title="Open the patient's record"
                    to={patientRecordPath(procedure.patient)}
                    buttonClassName="ml-auto"
                >
                    <ClipboardListIcon width={16} height={16} />
                    <ToolBarButtonLabel>Patient record</ToolBarButtonLabel>
                </ToolBarLink>
            </ToolBar>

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
        </>
    );
}

/** A piece of state in the toolbar, sized like its buttons. */
function ToolBarStatus({ title, children }) {
    return (
        <div
            title={title}
            className="flex items-center gap-1.5 px-1.5 py-1.5 m-1 text-sm whitespace-nowrap"
        >
            {children}
        </div>
    );
}

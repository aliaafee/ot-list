import { useState } from "react";
import { BedIcon, DoorOpenIcon, TriangleAlertIcon } from "lucide-react";

import ModalWindow from "./modal-window";
import ErrorBanner from "@/components/error-banner";
import FormField from "@/components/form-field";
import DateTimeField from "@/components/date-time-field";
import { api } from "@/lib/api";
import { ENCOUNTER_TYPES, encounterDetailOf } from "@/lib/encounter-types";
import { fromHospitalInput, hospitalNowInput } from "@/utils/dates";

/**
 * The small encounter actions: Discharge / Close visit, Move bed, and Mark
 * entered in error. Each is one call to the encounter routes; the server
 * checks the rules and the message it returns is shown as is.
 */

function useSave(onDone) {
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");
    const run = async (call) => {
        setSaving(true);
        setError("");
        try {
            const result = await call();
            setSaving(false);
            onDone(result);
        } catch (e) {
            setError(e.message || "Failed to save.");
            setSaving(false);
        }
    };
    return { saving, error, setError, run };
}

/** Discharge an admission, or close a day-case visit: set its end time. */
export function CloseEncounterModal({ encounter, onDone, onCancel }) {
    const def = ENCOUNTER_TYPES[encounter.type];
    const [endedAt, setEndedAt] = useState(
        fromHospitalInput(hospitalNowInput()),
    );
    const { saving, error, setError, run } = useSave(onDone);

    return (
        <ModalWindow
            title={def.closeAction}
            okLabel={def.closeAction}
            onOk={() => {
                if (!endedAt) return setError(`${def.endLabel} is required.`);
                return run(() =>
                    api.updateEncounter(encounter.id, { endedAt }),
                );
            }}
            onCancel={onCancel}
            icon={<DoorOpenIcon width={24} height={24} />}
            iconColor="bg-green-100 text-green-600"
            okColor="bg-green-600 hover:bg-green-500"
            loading={saving}
        >
            <div className="space-y-3 text-left">
                {error && <ErrorBanner>{error}</ErrorBanner>}
                <DateTimeField
                    label={def.endLabel}
                    value={endedAt}
                    onChange={setEndedAt}
                />
            </div>
        </ModalWindow>
    );
}

/**
 * Move an admitted patient to another bed. The server copies the new bed to
 * the patient's bookings from today on, so the OT lists and their printouts
 * follow.
 */
export function MoveBedModal({ admission, onDone, onCancel }) {
    const current = encounterDetailOf(admission) ?? {};
    const [ward, setWard] = useState(current.ward || "");
    const [bed, setBed] = useState(current.bed || "");
    const { saving, error, setError, run } = useSave(onDone);

    return (
        <ModalWindow
            title="Move bed"
            okLabel="Move"
            onOk={() => {
                if (!bed.trim() && !ward.trim()) {
                    return setError("Enter the new ward or bed.");
                }
                return run(() =>
                    api.updateEncounter(admission.id, undefined, { ward, bed }),
                );
            }}
            onCancel={onCancel}
            icon={<BedIcon width={24} height={24} />}
            iconColor="bg-blue-100 text-blue-600"
            okColor="bg-blue-600 hover:bg-blue-500"
            loading={saving}
        >
            <div className="space-y-3 text-left">
                {error && <ErrorBanner>{error}</ErrorBanner>}
                <div className="grid grid-cols-2 gap-2">
                    <FormField
                        label="Ward"
                        name="ward"
                        value={ward}
                        onChange={(e) => setWard(e.target.value)}
                    />
                    <FormField
                        label="Bed"
                        name="bed"
                        value={bed}
                        onChange={(e) => setBed(e.target.value)}
                    />
                </div>
            </div>
        </ModalWindow>
    );
}

/** Mark an encounter entered in error, with a reason. Nothing is deleted. */
export function MarkInErrorModal({ encounter, onDone, onCancel }) {
    const [reason, setReason] = useState("");
    const { saving, error, setError, run } = useSave(onDone);
    const label = ENCOUNTER_TYPES[encounter.type]?.label ?? encounter.type;

    return (
        <ModalWindow
            title={`Mark ${label.toLowerCase()} entered in error`}
            okLabel="Mark in error"
            onOk={() => {
                if (!reason.trim()) return setError("A reason is required.");
                return run(() =>
                    api.markEncounterEnteredInError(encounter.id, reason),
                );
            }}
            onCancel={onCancel}
            icon={<TriangleAlertIcon width={24} height={24} />}
            loading={saving}
        >
            <div className="space-y-3 text-left">
                <p className="text-sm text-gray-600">
                    The entry stays in the record, hidden by default. Entries
                    inside it must be marked first.
                </p>
                {error && <ErrorBanner>{error}</ErrorBanner>}
                <FormField
                    label="Reason"
                    name="reason"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                />
            </div>
        </ModalWindow>
    );
}

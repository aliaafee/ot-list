import { useMemo, useState } from "react";
import { ClipboardPlusIcon } from "lucide-react";

import ModalWindow from "./modal-window";
import ErrorBanner from "@/components/error-banner";
import EncounterForm from "@/components/encounters/encounter-form";
import { useSurgeons } from "@/components/encounters/use-encounters";
import { useCatalogue } from "@/contexts/catalogue-context";
import { ENCOUNTER_TYPES } from "@/lib/encounter-types";
import {
    fromProcedureCodeRecords,
    toProcedureCodesPayload,
} from "@/lib/procedure-codes";

/**
 * EncounterFormModal - create or edit one encounter, of any type.
 *
 * Used for Admit and Record operation on the OT list, and for adding and
 * editing on the patient record. What is done with the values is the
 * caller's `onSubmit`, so this stays one form for every route.
 *
 * Codes: a coded type's picker starts from `codeRecords` (the encounter's own
 * codes when editing, the booking's when recording an operation), resolved
 * only once the catalogue is loaded - resolving against an empty catalogue
 * and saving would delete them (CLAUDE.md, "Editing codes"). On edit
 * (`codesOnlyIfChanged`) codes are sent only when the user changed them.
 *
 * @param {string} type
 * @param {string} title
 * @param {string} [okLabel]
 * @param {ReactNode} [note] - shown above the form
 * @param {Object} initial - { encounter: {...}, detail: {...} }
 * @param {Object[]} [codeRecords]
 * @param {boolean} [codesOnlyIfChanged]
 * @param {boolean} [showEnd]
 * @param {function} onSubmit - async ({ encounter, detail, codes }) => result
 * @param {function} onDone - called with the result
 * @param {function} onCancel
 */
export default function EncounterFormModal({
    type,
    title,
    okLabel = "Save",
    note,
    initial,
    codeRecords,
    codesOnlyIfChanged = false,
    showEnd = true,
    onSubmit,
    onDone = () => {},
    onCancel = () => {},
}) {
    const def = ENCOUNTER_TYPES[type];
    const surgeons = useSurgeons();
    const { concepts, conceptById } = useCatalogue();

    const [encounter, setEncounter] = useState({
        startedAt: "",
        endedAt: "",
        provider: "",
        remarks: "",
        ...(initial?.encounter ?? {}),
    });
    const [detail, setDetail] = useState({ ...(initial?.detail ?? {}) });
    // Null until the user edits the codes; the starting list is derived.
    const [editedCodes, setEditedCodes] = useState(null);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");

    const startingCodes = useMemo(
        () =>
            !def.codes || concepts.length === 0
                ? null
                : fromProcedureCodeRecords(codeRecords ?? [], conceptById),
        [def.codes, concepts, conceptById, codeRecords],
    );
    const codes = editedCodes ?? startingCodes;

    const handleChange = (next) => {
        setEncounter(next.encounter);
        setDetail(next.detail);
        if (next.codes !== codes) setEditedCodes(next.codes);
    };

    const handleOk = async () => {
        if (!encounter.startedAt) {
            setError(`${def.startLabel} is required.`);
            return;
        }
        let codesPayload;
        if (def.codes) {
            if (codes === null) {
                setError("The procedure catalogue is still loading.");
                return;
            }
            if (!codesOnlyIfChanged || editedCodes !== null) {
                codesPayload = toProcedureCodesPayload(codes);
            }
        }

        setSaving(true);
        setError("");
        try {
            const result = await onSubmit({
                encounter,
                detail: def.detail ? detail : undefined,
                codes: codesPayload,
            });
            setSaving(false);
            onDone(result);
        } catch (e) {
            setError(e.message || "Failed to save.");
            setSaving(false);
        }
    };

    return (
        <ModalWindow
            title={title}
            okLabel={okLabel}
            onOk={handleOk}
            onCancel={onCancel}
            icon={<ClipboardPlusIcon width={24} height={24} />}
            iconColor="bg-blue-100 text-blue-600"
            okColor="bg-blue-600 hover:bg-blue-500"
            loading={saving}
            large={type === "procedure"}
        >
            <div className="space-y-3 text-left">
                {note && <div className="text-sm text-gray-700">{note}</div>}
                {error && <ErrorBanner>{error}</ErrorBanner>}
                <EncounterForm
                    type={type}
                    value={{ encounter, detail, codes }}
                    onChange={handleChange}
                    surgeons={surgeons}
                    showEnd={showEnd}
                />
            </div>
        </ModalWindow>
    );
}

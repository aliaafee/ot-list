import { useEffect, useRef, useState } from "react";
import { twMerge } from "tailwind-merge";
import { ChevronRightIcon } from "lucide-react";

import Button from "@/components/button";
import ErrorBanner from "@/components/error-banner";
import EncounterSummary from "./encounter-summary";
import { useEncounterLevel } from "./use-encounters";
import EncounterFormModal from "@/modals/encounter-form-modal";
import {
    CloseEncounterModal,
    MarkInErrorModal,
    MoveBedModal,
} from "@/modals/encounter-small-modals";
import { useAuth } from "@/contexts/auth-context";
import { api } from "@/lib/api";
import {
    ENCOUNTER_TYPES,
    bedLabel,
    childTypesOf,
    detailFormValue,
    encounterCodeRecordsOf,
    encounterDetailOf,
    isOpenEncounter,
} from "@/lib/encounter-types";
import { describeProcedureCode } from "@/lib/procedure-codes";
import { formatDateTime, formatTimestampDate } from "@/utils/dates";

/**
 * EncounterTree - a patient's record as a tree (specs/encounters/README.md,
 * "Reading the tree"). One level is loaded at a time: the top level here,
 * and a node's children only when it is opened, and only if it has any.
 *
 * @param {string} patientId
 * @param {boolean} showInError - include entries marked entered in error
 * @param {string[]} focusPath - ids from the top level down to an encounter
 *   to open the tree to, scroll into view and highlight
 */
export default function EncounterTree({
    patientId,
    showInError = false,
    focusPath = null,
}) {
    return (
        <EncounterLevel
            patientId={patientId}
            showInError={showInError}
            focusPath={focusPath}
        />
    );
}

function EncounterLevel({
    patientId,
    parentId,
    showInError,
    focusPath,
    depth = 0,
}) {
    const { items, loading, error } = useEncounterLevel({
        patientId,
        parentId,
        showInError,
    });

    if (error) return <ErrorBanner>{error}</ErrorBanner>;
    if (loading && items.length === 0) {
        return <div className="text-sm text-gray-500 p-2">Loading...</div>;
    }
    if (items.length === 0) {
        return depth === 0 ? (
            <div className="text-sm text-gray-500 p-2">
                No encounters recorded.
            </div>
        ) : null;
    }

    return (
        <ul className={twMerge("space-y-1", depth > 0 && "ml-6 mt-1")}>
            {items.map((encounter) => (
                <EncounterNode
                    key={encounter.id}
                    encounter={encounter}
                    showInError={showInError}
                    focusPath={focusPath}
                    depth={depth}
                />
            ))}
        </ul>
    );
}

/** The one line that names an encounter in the tree. */
function headline(encounter) {
    const def = ENCOUNTER_TYPES[encounter.type];
    const detail = encounterDetailOf(encounter) ?? {};
    if (encounter.type === "procedure") {
        const codes = encounterCodeRecordsOf(encounter);
        return codes.length
            ? codes.map((c) => describeProcedureCode(c, true)).join(" + ")
            : def.label;
    }
    if (encounter.type === "admission") {
        const bed = bedLabel(detail.ward, detail.bed);
        return bed ? `${def.label} · ${bed}` : def.label;
    }
    return def?.label ?? encounter.type;
}

function EncounterNode({ encounter, showInError, focusPath, depth }) {
    const { canEdit, isAdmin } = useAuth();
    const onPath = focusPath?.[depth] === encounter.id;
    const isTarget = onPath && depth === focusPath.length - 1;
    const [open, setOpen] = useState(onPath);
    const rowRef = useRef(null);

    // The path can arrive after the node has mounted: open it when it does.
    const [wasOnPath, setWasOnPath] = useState(onPath);
    if (onPath !== wasOnPath) {
        setWasOnPath(onPath);
        if (onPath) setOpen(true);
    }
    useEffect(() => {
        if (isTarget) {
            rowRef.current?.scrollIntoView({
                behavior: "smooth",
                block: "center",
            });
        }
    }, [isTarget]);
    const [modal, setModal] = useState(null);
    const [error, setError] = useState("");

    const def = ENCOUNTER_TYPES[encounter.type];
    const isOpen = isOpenEncounter(encounter);
    const inError = encounter.enteredInError;
    const hasChildren = encounter.childCount > 0 || showInError;
    const closeModal = () => setModal(null);

    const unmark = async () => {
        setError("");
        try {
            await api.unmarkEncounterEnteredInError(encounter.id);
        } catch (e) {
            setError(e.message);
        }
    };

    return (
        <li
            className={twMerge(
                "rounded-lg bg-gray-100",
                inError && "opacity-60 border border-red-300",
                isTarget && "ring-2 ring-blue-400",
            )}
            ref={rowRef}
        >
            <div
                className="flex items-center gap-2 p-2 cursor-pointer hover:bg-gray-200 rounded-lg"
                onClick={() => setOpen(!open)}
            >
                <ChevronRightIcon
                    width={16}
                    height={16}
                    className={twMerge(
                        "transition-transform shrink-0",
                        open && "rotate-90",
                    )}
                />
                <span className="text-xs text-gray-600 w-24 shrink-0">
                    {formatTimestampDate(encounter.startedAt)}
                </span>
                <span className="font-medium truncate">
                    {headline(encounter)}
                </span>
                {isOpen && !inError && (
                    <span className="text-xs px-2 rounded bg-green-200 text-green-800">
                        Open
                    </span>
                )}
                {inError && (
                    <span className="text-xs px-2 rounded bg-red-200 text-red-800">
                        Entered in error
                    </span>
                )}
                {encounter.childCount > 0 && (
                    <span className="text-xs text-gray-500 ml-auto shrink-0">
                        {encounter.childCount} inside
                    </span>
                )}
            </div>

            {open && (
                <div className="px-2 pb-2 space-y-2">
                    <EncounterSummary encounter={encounter} />
                    {error && <ErrorBanner>{error}</ErrorBanner>}
                    {canEdit && (
                        <div className="flex flex-wrap gap-2">
                            {!inError && (
                                <>
                                    <Button
                                        size="sm"
                                        variant="secondary"
                                        onClick={() => setModal("edit")}
                                    >
                                        Edit
                                    </Button>
                                    {isOpen && def.closeAction && (
                                        <Button
                                            size="sm"
                                            variant="secondary"
                                            onClick={() => setModal("close")}
                                        >
                                            {def.closeAction}
                                        </Button>
                                    )}
                                    {isOpen &&
                                        encounter.type === "admission" && (
                                            <Button
                                                size="sm"
                                                variant="secondary"
                                                onClick={() => setModal("move")}
                                            >
                                                Move bed
                                            </Button>
                                        )}
                                    {childTypesOf(encounter.type).map((t) => (
                                        <Button
                                            key={t}
                                            size="sm"
                                            variant="secondary"
                                            onClick={() => setModal(`add:${t}`)}
                                        >
                                            Add{" "}
                                            {ENCOUNTER_TYPES[
                                                t
                                            ].label.toLowerCase()}
                                        </Button>
                                    ))}
                                    <Button
                                        size="sm"
                                        variant="ghost"
                                        onClick={() => setModal("error")}
                                    >
                                        Mark entered in error
                                    </Button>
                                </>
                            )}
                            {inError && isAdmin && (
                                <Button
                                    size="sm"
                                    variant="secondary"
                                    onClick={unmark}
                                >
                                    Unmark entered in error
                                </Button>
                            )}
                        </div>
                    )}
                    <div className="text-xs text-gray-500">
                        Recorded {formatDateTime(encounter.created)}
                    </div>
                    {hasChildren && (
                        <EncounterLevel
                            parentId={encounter.id}
                            showInError={showInError}
                            focusPath={focusPath}
                            depth={depth + 1}
                        />
                    )}
                </div>
            )}

            {modal === "edit" && (
                <EncounterFormModal
                    type={encounter.type}
                    title={`Edit ${def.label.toLowerCase()}`}
                    initial={{
                        encounter: {
                            startedAt: encounter.startedAt,
                            endedAt: encounter.endedAt,
                            provider: encounter.provider,
                            remarks: encounter.remarks,
                        },
                        detail: detailFormValue(
                            encounter.type,
                            encounterDetailOf(encounter),
                        ),
                    }}
                    codeRecords={encounterCodeRecordsOf(encounter)}
                    codesOnlyIfChanged
                    onSubmit={({ encounter: e, detail, codes }) =>
                        api.updateEncounter(encounter.id, e, detail, codes)
                    }
                    onDone={closeModal}
                    onCancel={closeModal}
                />
            )}
            {modal?.startsWith("add:") && (
                <EncounterFormModal
                    type={modal.slice(4)}
                    title={`Add ${ENCOUNTER_TYPES[modal.slice(4)].label.toLowerCase()}`}
                    initial={{ detail: detailFormValue(modal.slice(4), {}) }}
                    onSubmit={({ encounter: e, detail, codes }) =>
                        api.createEncounter(
                            {
                                ...e,
                                patient: encounter.patient,
                                type: modal.slice(4),
                                parent: encounter.id,
                            },
                            withoutBlankLink(detail),
                            codes,
                        )
                    }
                    onDone={() => {
                        closeModal();
                        setOpen(true);
                    }}
                    onCancel={closeModal}
                />
            )}
            {modal === "close" && (
                <CloseEncounterModal
                    encounter={encounter}
                    onDone={closeModal}
                    onCancel={closeModal}
                />
            )}
            {modal === "move" && (
                <MoveBedModal
                    admission={encounter}
                    onDone={closeModal}
                    onCancel={closeModal}
                />
            )}
            {modal === "error" && (
                <MarkInErrorModal
                    encounter={encounter}
                    onDone={closeModal}
                    onCancel={closeModal}
                />
            )}
        </li>
    );
}

/** A new procedure added by hand has no booking; don't send an empty link. */
function withoutBlankLink(detail) {
    if (!detail || detail.bookedProcedure) return detail;
    const { bookedProcedure: _unused, ...rest } = detail;
    return rest;
}

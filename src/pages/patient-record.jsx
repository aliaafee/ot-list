import { useEffect, useState } from "react";
import { useParams, useSearchParams } from "react-router";
import { ChevronLeft } from "lucide-react";

import BodyLayout from "@/components/body-layout";
import Button from "@/components/button";
import ErrorBanner from "@/components/error-banner";
import LabelValue from "@/components/label-value";
import { ToolBar, ToolBarButtonLabel, ToolBarLink } from "@/components/toolbar";
import EncounterTree from "@/components/encounters/encounter-tree";
import { useEncounterPath } from "@/components/encounters/use-encounters";
import EncounterFormModal from "@/modals/encounter-form-modal";
import { useAuth } from "@/contexts/auth-context";
import { api } from "@/lib/api";
import { pb } from "@/lib/pb";
import {
    ENCOUNTER_TYPES,
    canReadEncounters,
    detailFormValue,
    topLevelTypes,
} from "@/lib/encounter-types";
import { age } from "@/utils/dates";

const Tools = () => (
    <ToolBar>
        <ToolBarLink title="Patients" to="/patients">
            <ChevronLeft width={16} height={16} />
            <ToolBarButtonLabel>Patients</ToolBarButtonLabel>
        </ToolBarLink>
    </ToolBar>
);

/**
 * PatientRecord - one patient's record, as a tree of encounters
 * (specs/encounters/README.md, "Screens"). Doctors and admins only:
 * receptionists cannot read encounters.
 */
export default function PatientRecord() {
    const { patientId } = useParams();
    const [searchParams] = useSearchParams();
    const focusPath = useEncounterPath(searchParams.get("encounter"));
    const { user, canEdit } = useAuth();
    const [patient, setPatient] = useState(null);
    const [error, setError] = useState(null);
    const [showInError, setShowInError] = useState(false);
    const [adding, setAdding] = useState(null);

    useEffect(() => {
        let cancelled = false;
        pb.collection("patients")
            .getOne(patientId, { requestKey: null })
            .then((record) => {
                if (!cancelled) setPatient(record);
            })
            .catch((err) => {
                if (!cancelled) setError(err.message || String(err));
            });
        return () => {
            cancelled = true;
        };
    }, [patientId]);

    if (!canReadEncounters(user?.role)) {
        return (
            <BodyLayout header={<Tools />}>
                <ErrorBanner>
                    Patient records are available to doctors and admins only.
                </ErrorBanner>
            </BodyLayout>
        );
    }

    return (
        <BodyLayout header={<Tools />}>
            {error && <ErrorBanner>{error}</ErrorBanner>}
            {patient && (
                <div className="mb-4">
                    <h1 className="text-xl">{patient.name}</h1>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-2 mt-2">
                        <LabelValue label="NID" value={patient.nid} />
                        <LabelValue
                            label="Hospital ID"
                            value={patient.hospitalId}
                        />
                        <LabelValue
                            label="Age/Sex"
                            value={`${patient.dateOfBirth ? age(patient.dateOfBirth) : "-"} / ${patient.sex?.[0]?.toUpperCase() || "-"}`}
                        />
                        <LabelValue label="Phone" value={patient.phone} />
                    </div>
                </div>
            )}

            <div className="flex flex-wrap items-center gap-2 mb-2">
                {canEdit &&
                    topLevelTypes().map((type) => (
                        <Button
                            key={type}
                            size="sm"
                            onClick={() => setAdding(type)}
                        >
                            {type === "admission"
                                ? "Admit"
                                : `New ${ENCOUNTER_TYPES[type].label.toLowerCase()}`}
                        </Button>
                    ))}
                <label className="ml-auto text-sm flex items-center gap-1">
                    <input
                        type="checkbox"
                        checked={showInError}
                        onChange={(e) => setShowInError(e.target.checked)}
                    />
                    Show entries in error
                </label>
            </div>

            <EncounterTree
                patientId={patientId}
                showInError={showInError}
                focusPath={focusPath}
            />

            {adding && (
                <EncounterFormModal
                    type={adding}
                    title={
                        adding === "admission"
                            ? "Admit"
                            : `New ${ENCOUNTER_TYPES[adding].label.toLowerCase()}`
                    }
                    initial={{
                        detail: {
                            ...detailFormValue(adding, {}),
                            ...(adding === "admission"
                                ? { admissionType: "elective" }
                                : {}),
                            ...(adding === "outpatient"
                                ? { visitType: "dayCase" }
                                : {}),
                        },
                    }}
                    showEnd={adding !== "admission"}
                    onSubmit={({ encounter, detail, codes }) =>
                        api.createEncounter(
                            { ...encounter, patient: patientId, type: adding },
                            detail,
                            codes,
                        )
                    }
                    onDone={() => setAdding(null)}
                    onCancel={() => setAdding(null)}
                />
            )}
        </BodyLayout>
    );
}

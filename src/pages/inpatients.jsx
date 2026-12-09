import { useState } from "react";
import { Link } from "react-router";
import dayjs from "dayjs";
import { ChevronLeft } from "lucide-react";

import BodyLayout from "@/components/body-layout";
import Button from "@/components/button";
import ErrorBanner from "@/components/error-banner";
import { ToolBar, ToolBarButtonLabel, ToolBarLink } from "@/components/toolbar";
import { useLiveList } from "@/components/encounters/use-encounters";
import {
    CloseEncounterModal,
    MoveBedModal,
} from "@/modals/encounter-small-modals";
import { useAuth } from "@/contexts/auth-context";
import { hospitalToday } from "@/lib/app-settings";
import {
    ENCOUNTER_EXPAND,
    bedLabel,
    canReadEncounters,
    encounterDetailOf,
} from "@/lib/encounter-types";
import { formatDateTime, hospitalTime } from "@/utils/dates";

const Tools = () => (
    <ToolBar>
        <ToolBarLink title="Home" to="/">
            <ChevronLeft width={16} height={16} />
            <ToolBarButtonLabel>Home</ToolBarButtonLabel>
        </ToolBarLink>
    </ToolBar>
);

const EXPAND = `${ENCOUNTER_EXPAND},patient`;

/**
 * Inpatients - everyone in hospital now: open admissions by ward and bed,
 * then open day cases (specs/encounters/README.md, "Screens"). Doctors and
 * admins only. Move bed and Discharge are here as on the patient record.
 */
export default function Inpatients() {
    const { user, canEdit } = useAuth();
    const allowed = canReadEncounters(user?.role);

    const admissions = useLiveList(
        "encounters",
        allowed
            ? 'type = "admission" && endedAt = "" && enteredInError = false'
            : null,
        { sort: "+startedAt", expand: EXPAND },
    );
    const dayCases = useLiveList(
        "encounters",
        allowed
            ? 'type = "outpatient" && endedAt = "" && enteredInError = false'
            : null,
        { sort: "+startedAt", expand: EXPAND },
    );
    const [modal, setModal] = useState(null);

    if (!allowed) {
        return (
            <BodyLayout header={<Tools />}>
                <ErrorBanner>
                    Inpatients are available to doctors and admins only.
                </ErrorBanner>
            </BodyLayout>
        );
    }

    // By ward, then bed, as the wards are walked.
    const sortedAdmissions = [...admissions.items].sort((a, b) =>
        bedLabel(
            encounterDetailOf(a)?.ward,
            encounterDetailOf(a)?.bed,
        ).localeCompare(
            bedLabel(encounterDetailOf(b)?.ward, encounterDetailOf(b)?.bed),
            undefined,
            { numeric: true },
        ),
    );

    return (
        <BodyLayout header={<Tools />}>
            <h1 className="mb-2 text-xl">
                Inpatients{" "}
                <span className="text-sm text-gray-500">
                    {admissions.items.length} admitted
                </span>
            </h1>
            {admissions.error && <ErrorBanner>{admissions.error}</ErrorBanner>}
            <StayTable
                stays={sortedAdmissions}
                loading={admissions.loading}
                empty="No one is admitted."
                showBed
                actions={(stay) =>
                    canEdit && (
                        <>
                            <Button
                                size="xs"
                                variant="secondary"
                                onClick={() => setModal({ kind: "move", stay })}
                            >
                                Move bed
                            </Button>
                            <Button
                                size="xs"
                                variant="secondary"
                                onClick={() =>
                                    setModal({ kind: "close", stay })
                                }
                            >
                                Discharge
                            </Button>
                        </>
                    )
                }
            />

            <h2 className="mt-6 mb-2 text-lg">
                Day cases in hospital{" "}
                <span className="text-sm text-gray-500">
                    {dayCases.items.length}
                </span>
            </h2>
            {dayCases.error && <ErrorBanner>{dayCases.error}</ErrorBanner>}
            <StayTable
                stays={dayCases.items}
                loading={dayCases.loading}
                empty="No day cases in hospital."
                actions={(stay) =>
                    canEdit && (
                        <Button
                            size="xs"
                            variant="secondary"
                            onClick={() => setModal({ kind: "close", stay })}
                        >
                            Close visit
                        </Button>
                    )
                }
            />

            {modal?.kind === "move" && (
                <MoveBedModal
                    admission={modal.stay}
                    onDone={() => setModal(null)}
                    onCancel={() => setModal(null)}
                />
            )}
            {modal?.kind === "close" && (
                <CloseEncounterModal
                    encounter={modal.stay}
                    onDone={() => setModal(null)}
                    onCancel={() => setModal(null)}
                />
            )}
        </BodyLayout>
    );
}

/** Days since admission, on hospital calendar dates; 0 on the day itself. */
function daysIn(startedAt) {
    const admitted = hospitalTime(startedAt).format("YYYY-MM-DD");
    return dayjs(hospitalToday()).diff(dayjs(admitted), "day");
}

function StayTable({ stays, loading, empty, showBed = false, actions }) {
    if (loading && stays.length === 0) {
        return <div className="text-sm text-gray-500">Loading...</div>;
    }
    if (stays.length === 0) {
        return <div className="text-sm text-gray-500">{empty}</div>;
    }
    return (
        <div className="overflow-x-auto border border-gray-200 rounded-lg">
            <table className="min-w-full divide-y divide-gray-200 text-sm">
                <thead className="bg-gray-50 text-xs text-gray-500 uppercase">
                    <tr>
                        {showBed && (
                            <th className="px-3 py-2 text-left">Bed</th>
                        )}
                        <th className="px-3 py-2 text-left">Patient</th>
                        <th className="px-3 py-2 text-left">Since</th>
                        <th className="px-3 py-2 text-left">Days</th>
                        <th className="px-3 py-2 text-left">Consultant</th>
                        <th className="px-3 py-2 text-left">Diagnosis</th>
                        <th className="px-3 py-2"></th>
                    </tr>
                </thead>
                <tbody className="divide-y divide-gray-200 bg-white">
                    {stays.map((stay) => {
                        const detail = encounterDetailOf(stay) ?? {};
                        const patient = stay.expand?.patient;
                        return (
                            <tr key={stay.id}>
                                {showBed && (
                                    <td className="px-3 py-2 font-medium">
                                        {bedLabel(detail.ward, detail.bed) ||
                                            "-"}
                                    </td>
                                )}
                                <td className="px-3 py-2">
                                    <Link
                                        className="text-blue-700 hover:underline"
                                        to={`/patients/${stay.patient}`}
                                    >
                                        {patient?.name ?? "Patient"}
                                    </Link>
                                    <div className="text-xs text-gray-500">
                                        {patient?.nid} {patient?.hospitalId}
                                    </div>
                                </td>
                                <td className="px-3 py-2">
                                    {formatDateTime(stay.startedAt)}
                                </td>
                                <td className="px-3 py-2">
                                    {daysIn(stay.startedAt)}
                                </td>
                                <td className="px-3 py-2">
                                    {stay.expand?.provider?.name ?? "-"}
                                </td>
                                <td className="px-3 py-2">
                                    {detail.diagnosis || "-"}
                                </td>
                                <td className="px-3 py-2">
                                    <div className="flex gap-1 justify-end">
                                        {actions(stay)}
                                    </div>
                                </td>
                            </tr>
                        );
                    })}
                </tbody>
            </table>
        </div>
    );
}

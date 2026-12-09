import { useCallback, useEffect, useState } from "react";

import { pb } from "@/lib/pb";
import {
    ENCOUNTER_EXPAND,
    childEncountersFilter,
    topLevelEncountersFilter,
} from "@/lib/encounter-types";

/**
 * Data for the encounter screens (specs/encounters/README.md, "Screens").
 *
 * Every hook here fetches with a filter and subscribes with the same filter
 * passed to `subscribe` itself, so two instances never share a subscription
 * key (CLAUDE.md, "Realtime subscriptions"). A change re-fetches the list
 * rather than patching it: lists are small, and a write also changes counts
 * and detail rows the event does not carry.
 */

/**
 * A filtered, expanded, live list of records.
 *
 * @param {string} collection
 * @param {string|null} filter - null while there is nothing to load
 * @param {Object} options - { sort, expand }
 */
export function useLiveList(collection, filter, { sort, expand } = {}) {
    const [items, setItems] = useState([]);
    const [loading, setLoading] = useState(!!filter);
    const [error, setError] = useState(null);
    const [version, setVersion] = useState(0);

    const reload = useCallback(() => setVersion((v) => v + 1), []);

    useEffect(() => {
        if (!filter) return undefined;

        let cancelled = false;
        let unsubscribe;

        const fetchList = async () => {
            try {
                const records = await pb.collection(collection).getFullList({
                    filter,
                    sort,
                    expand,
                    requestKey: null,
                });
                if (!cancelled) {
                    setItems(records);
                    setError(null);
                }
            } catch (err) {
                if (!cancelled) setError(err.message || String(err));
            } finally {
                if (!cancelled) setLoading(false);
            }
        };

        fetchList();

        (async () => {
            try {
                const off = await pb
                    .collection(collection)
                    .subscribe("*", () => fetchList(), { filter });
                if (cancelled) {
                    off();
                    return;
                }
                unsubscribe = off;
            } catch (err) {
                console.error(`Error subscribing to ${collection}:`, err);
            }
        })();

        return () => {
            cancelled = true;
            if (unsubscribe) unsubscribe();
        };
    }, [collection, filter, sort, expand, version]);

    return { items: filter ? items : [], loading, error, reload };
}

/** One level of a patient's tree: the top level, or one node's children. */
export function useEncounterLevel({ patientId, parentId, showInError }) {
    let filter = null;
    if (parentId) {
        filter = childEncountersFilter(parentId, { showInError });
    } else if (patientId) {
        filter = topLevelEncountersFilter(patientId, { showInError });
    }
    return useLiveList("encounters", filter, {
        // The top level newest first; inside a stay, in the order it happened.
        sort: parentId ? "+startedAt" : "-startedAt",
        expand: ENCOUNTER_EXPAND,
    });
}

/**
 * A patient's open, live admission and day-case encounters - what the OT list
 * needs to offer Admit or Move bed, and where a recorded operation will go.
 */
export function useOpenStays(patientId) {
    const filter = patientId
        ? pb.filter(
              'patient = {:patient} && (type = "admission" || type = "outpatient") && endedAt = "" && enteredInError = false',
              { patient: patientId },
          )
        : null;
    return useLiveList("encounters", filter, {
        sort: "-startedAt",
        expand: ENCOUNTER_EXPAND,
    });
}

/** The live procedure encounter recorded for a booking, if any. */
export function useBookingOperation(bookingId) {
    const filter = bookingId
        ? pb.filter(
              "bookedProcedure = {:booking} && encounter.enteredInError = false",
              { booking: bookingId },
          )
        : null;
    const { items, loading, error, reload } = useLiveList(
        "procedureEncounters",
        filter,
        { expand: "encounter" },
    );
    return { operation: items[0] ?? null, loading, error, reload };
}

/** Surgeons not disabled, by name, for the provider select. */
export function useSurgeons() {
    const [surgeons, setSurgeons] = useState([]);
    useEffect(() => {
        let cancelled = false;
        pb.collection("surgeons")
            .getFullList({
                filter: "disabled = false",
                sort: "name",
                requestKey: null,
            })
            .then((records) => {
                if (!cancelled) setSurgeons(records);
            })
            .catch((err) => console.error("Error loading surgeons:", err));
        return () => {
            cancelled = true;
        };
    }, []);
    return surgeons;
}

const BEDS_REFRESH_MS = 60 * 1000;

/**
 * Who is in which bed now, from the `currentBeds` view, which every signed-in
 * user may read (specs/encounters/README.md, "Beds for everyone"). A view
 * sends no realtime events, so this re-fetches every minute and whenever the
 * window regains focus.
 *
 * @param {boolean} enabled - false to load nothing
 */
export function useCurrentBeds(enabled) {
    const [items, setItems] = useState([]);
    const [loading, setLoading] = useState(enabled);
    const [error, setError] = useState(null);

    useEffect(() => {
        if (!enabled) return undefined;
        let cancelled = false;

        const fetchBeds = async () => {
            try {
                const records = await pb
                    .collection("currentBeds")
                    .getFullList({ expand: "patient", requestKey: null });
                if (!cancelled) {
                    setItems(records);
                    setError(null);
                }
            } catch (err) {
                if (!cancelled) setError(err.message || String(err));
            } finally {
                if (!cancelled) setLoading(false);
            }
        };

        fetchBeds();
        const timer = setInterval(fetchBeds, BEDS_REFRESH_MS);
        window.addEventListener("focus", fetchBeds);
        return () => {
            cancelled = true;
            clearInterval(timer);
            window.removeEventListener("focus", fetchBeds);
        };
    }, [enabled]);

    return { items: enabled ? items : [], loading, error };
}

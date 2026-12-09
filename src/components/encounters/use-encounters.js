import { useCallback, useEffect, useState } from "react";

import { pb } from "@/lib/pb";
import {
    ENCOUNTER_EXPAND,
    bookingOperationQuery,
    encounterLevelQuery,
    openStaysQuery,
} from "@/lib/encounter-types";

/**
 * Data for the encounter screens (specs/encounters/README.md, "Screens").
 *
 * Every hook here takes a live query from src/lib/encounter-types.js: it
 * fetches with `filter` and subscribes with `watch`, passed to `subscribe`
 * itself (CLAUDE.md, "Realtime subscriptions"). `watch` names only fields
 * that never change, so the event that takes a row out of `filter` (a
 * discharge, an error mark) is still delivered. A change re-fetches the list
 * rather than patching it: lists are small, and a write also changes counts
 * and detail rows the event does not carry.
 */

/**
 * A filtered, expanded, live list of records.
 *
 * @param {Object|null} query - { collection?, filter, watchCollection?, watch },
 *   null while there is nothing to load; collections default to "encounters"
 * @param {Object} options - { sort, expand }
 */
export function useLiveList(query, { sort, expand } = {}) {
    const collection = query?.collection ?? "encounters";
    const filter = query?.filter ?? null;
    const watchCollection = query?.watchCollection ?? collection;
    const watch = query?.watch ?? filter;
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
                    .collection(watchCollection)
                    .subscribe("*", () => fetchList(), { filter: watch });
                if (cancelled) {
                    off();
                    return;
                }
                unsubscribe = off;
            } catch (err) {
                console.error(`Error subscribing to ${watchCollection}:`, err);
            }
        })();

        return () => {
            cancelled = true;
            if (unsubscribe) unsubscribe();
        };
    }, [collection, filter, watchCollection, watch, sort, expand, version]);

    return { items: filter ? items : [], loading, error, reload };
}

/** One level of a patient's tree: the top level, or one node's children. */
export function useEncounterLevel({ patientId, parentId, showInError }) {
    const query = encounterLevelQuery({ patientId, parentId, showInError });
    return useLiveList(query, {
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
    return useLiveList(openStaysQuery(patientId), {
        sort: "-startedAt",
        expand: ENCOUNTER_EXPAND,
    });
}

/** The live procedure encounter recorded for a booking, if any. */
export function useBookingOperation(bookingId, patientId) {
    const { items, loading, error, reload } = useLiveList(
        bookingOperationQuery(bookingId, patientId),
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

/** More than any real tree is deep; stops a broken chain from looping. */
const MAX_DEPTH = 20;

/**
 * The ids from the top of the tree down to an encounter, so the tree can open
 * each level on the way to it. Null until loaded, or if it cannot be read.
 */
export function useEncounterPath(encounterId) {
    // Kept with the id it was loaded for, so a new id reads null at once.
    const [loaded, setLoaded] = useState({ id: null, path: null });
    useEffect(() => {
        if (!encounterId) return undefined;
        let cancelled = false;
        (async () => {
            try {
                const ids = [];
                let id = encounterId;
                while (id && ids.length < MAX_DEPTH) {
                    const record = await pb
                        .collection("encounters")
                        .getOne(id, { fields: "id,parent", requestKey: null });
                    ids.unshift(record.id);
                    id = record.parent;
                }
                if (!cancelled) setLoaded({ id: encounterId, path: ids });
            } catch (err) {
                console.error("Error loading the encounter's place:", err);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [encounterId]);
    return encounterId && loaded.id === encounterId ? loaded.path : null;
}

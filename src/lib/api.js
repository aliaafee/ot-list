import { pb } from "./pb";

export const api = {
    async addProcedureWithPatient(patient, procedure) {
        const response = await pb.send("/api/add-procedure-with-patient", {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
            },
            body: JSON.stringify({ patient, procedure }),
        });

        console.log("API response:", response);

        if (!response.success) {
            throw new Error(
                response.message ||
                    "Failed to add procedure with patient, unknown error.",
            );
        }

        return response.procedure;
    },

    async bulkUpdateProcedures(procedures) {
        const response = await pb.send(`/api/bulk-update-procedures`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
            },
            body: JSON.stringify({ procedures }),
        });

        if (!response.success) {
            throw new Error(
                response.message ||
                    "Failed to bulk update procedures, unknown error.",
            );
        }

        return response.updated;
    },

    async addPacStatus(procedureId, pacStatus) {
        const response = await pb.send(`/api/add-pac-status`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
            },
            body: JSON.stringify({ procedureId, pacStatus }),
        });

        if (!response.success) {
            throw new Error(
                response.message || "Failed to add PAC status, unknown error.",
            );
        }

        return response.pacStatus;
    },

    /**
     * Tick, untick or comment on one checklist item.
     *
     * `checked` and `comment` are independent - omit one to leave that side
     * alone. The server stamps who and when for whichever is sent, which is
     * why this is a route rather than a collection update.
     */
    async setChecklistItem(itemId, { checked, comment } = {}) {
        const payload = { itemId };
        if (checked !== undefined) payload.checked = checked;
        if (comment !== undefined) payload.comment = comment;

        const response = await pb.send(`/api/set-checklist-item`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
            },
            body: JSON.stringify(payload),
        });

        if (!response.success) {
            throw new Error(
                response.message || "Failed to update checklist item.",
            );
        }

        return response.item;
    },

    /**
     * Add a one-off item to a single procedure's checklist.
     *
     * Marked custom server-side, so a later code change leaves it alone rather
     * than sweeping it away as no longer matching any template.
     */
    async addChecklistItem(procedureId, { label, group, required, hint } = {}) {
        const response = await pb.send(`/api/add-checklist-item`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
            },
            body: JSON.stringify({
                procedureId,
                label,
                group,
                required,
                hint,
            }),
        });

        if (!response.success) {
            throw new Error(
                response.message || "Failed to add checklist item.",
            );
        }

        return response.item;
    },

    /** Delete a custom checklist item. Template items are not removable. */
    async removeChecklistItem(itemId) {
        const response = await pb.send(`/api/remove-checklist-item`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
            },
            body: JSON.stringify({ itemId }),
        });

        if (!response.success) {
            throw new Error(
                response.message || "Failed to remove checklist item.",
            );
        }

        return true;
    },

    /**
     * What a checklist would assemble to for these codes, for the template
     * authoring page. Runs the same assembly as the write paths, so the answer
     * is the one a procedure would actually get.
     *
     * @param {Array} codes - [{ conceptId, priority? }]; priority is a
     *   qualifier on each code, and none means not recorded
     * @param {Object} [patient] - { ageMonths, sex }, each null when unknown
     */
    async previewChecklist(codes, patient) {
        const response = await pb.send(`/api/preview-checklist`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
            },
            body: JSON.stringify({ codes, patient }),
        });

        if (!response.success) {
            throw new Error(response.message || "Failed to preview checklist.");
        }

        return response;
    },

    /**
     * Every checklist template with its items, as the JSON export file.
     * Sites and concepts are catalogue ids, so the file imports into another
     * database.
     */
    async exportChecklistTemplates() {
        return await pb.send(`/api/export-checklist-templates`, {
            method: "GET",
        });
    },

    /**
     * Import templates from an export file. With `dryRun`, nothing is written
     * and the result says what would happen. Validation problems come back in
     * `errors` rather than as a thrown error - the caller shows them - and
     * nothing is written when there are any.
     *
     * @returns {Promise<Object>} { success, created, templates, skipped,
     *   warnings, errors }
     */
    async importChecklistTemplates(
        file,
        { dryRun = false, inactive = false } = {},
    ) {
        return await pb.send(`/api/import-checklist-templates`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
            },
            body: JSON.stringify({ file, dryRun, inactive }),
        });
    },

    /**
     * Edit a patient. A route rather than a collection update, because a date
     * of birth or sex entered where it was missing rebuilds the patient's
     * today and future checklists in the same transaction.
     */
    async updatePatient(id, changes) {
        const response = await pb.send(`/api/update-patient`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
            },
            body: JSON.stringify({ id, changes }),
        });

        if (!response.success) {
            throw new Error(response.message || "Failed to update patient.");
        }

        return response.patient;
    },

    /**
     * Rebuild one procedure's checklist from its current codes, day, patient
     * and templates. Ticks and comments survive. Returns what changed:
     * { added, removed, madeInapplicable, restored }.
     */
    async rebuildChecklist(procedureId) {
        const response = await pb.send(`/api/rebuild-checklist`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
            },
            body: JSON.stringify({ procedureId }),
        });

        if (!response.success) {
            throw new Error(response.message || "Failed to rebuild checklist.");
        }

        return response;
    },

    async bulkCreateOtDays(otListId, dates, disabled = false) {
        const response = await pb.send(`/api/ot-days/bulk-create`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
            },
            body: JSON.stringify({ otListId, dates, disabled }),
        });

        if (!response.success) {
            throw new Error(
                response.message ||
                    "Failed to bulk create OT days, unknown error.",
            );
        }

        return response;
    },

    async generateOtListHtml(otDayId) {
        const response = await pb.send(`/api/lists/${otDayId}/html`, {
            method: "GET",
            headers: {
                "Content-Type": "application/json",
            },
        });

        if (!response.success) {
            throw new Error(response.message || "Failed to generate report.");
        }

        return response.report;
    },

    /**
     * One page of the All Procedures table.
     *
     * `query` is the page's own URL parameters (search, toggles, filters,
     * `page`) plus `perPage`. The server turns them into the filter, so the
     * table and the CSV export cannot disagree. Resolves to the collection
     * API's list shape: `{ page, perPage, totalItems, totalPages, items }`.
     */
    async searchProcedures(query) {
        const response = await pb.send(`/api/procedures/search`, {
            method: "GET",
            query,
        });

        if (!response.success) {
            throw new Error(response.message || "Failed to search procedures.");
        }

        return response;
    },

    /**
     * The All Procedures page as a CSV file, generated on the server.
     *
     * `query` is the page's own URL parameters (search, toggles, filters);
     * the server exports every procedure they match, not one page of them.
     * Resolves to `{ content, type, fileName }`.
     */
    async exportProceduresCsv(query) {
        const response = await pb.send(`/api/procedures/csv`, {
            method: "GET",
            query,
        });

        if (!response.success) {
            throw new Error(response.message || "Failed to export procedures.");
        }

        return response.report;
    },

    /**
     * Record an encounter (specs/encounters/plan.md). `encounter` holds
     * patient, type, parent, startedAt, endedAt, provider and remarks;
     * `detail` the type's own fields; `codes` a coded type's NSPC codes, in
     * the shape the procedure-code picker produces. Doctors and admins only.
     * Resolves to the encounter with its detail and codes expanded.
     */
    async createEncounter(encounter, detail, codes) {
        return encounterRequest("/api/encounters/create", {
            encounter,
            ...(detail ? { detail } : {}),
            ...(codes !== undefined ? { codes } : {}),
        });
    },

    /**
     * Change an encounter's times, provider, remarks or detail fields. Type,
     * patient and parent never change. Leave `codes` undefined to keep the
     * stored codes; an empty list clears them.
     */
    async updateEncounter(id, encounter, detail, codes) {
        return encounterRequest("/api/encounters/update", {
            id,
            ...(encounter ? { encounter } : {}),
            ...(detail ? { detail } : {}),
            ...(codes !== undefined ? { codes } : {}),
        });
    },

    /**
     * Record the operation done for a booking: a procedure encounter linked to
     * it, under the patient's open admission or day case, or under a day case
     * the server creates when the patient was not admitted. Resolves to
     * `{ encounter, parentId, createdDayCase }`.
     */
    async recordOperation(bookedProcedureId, encounter, detail, codes) {
        const response = await pb.send("/api/encounters/record-operation", {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
            },
            body: JSON.stringify({
                bookedProcedureId,
                encounter,
                ...(detail ? { detail } : {}),
                ...(codes !== undefined ? { codes } : {}),
            }),
        });

        if (!response.success) {
            throw new Error(
                response.message || "Failed to record the operation.",
            );
        }

        return response;
    },

    /** Mark an encounter entered in error. Nothing is deleted. */
    async markEncounterEnteredInError(id, reason) {
        return encounterRequest("/api/encounters/mark-entered-in-error", {
            id,
            reason,
        });
    },

    /** Undo a mark of entered in error. Admins only. */
    async unmarkEncounterEnteredInError(id) {
        return encounterRequest("/api/encounters/mark-entered-in-error", {
            id,
            undo: true,
        });
    },
};

async function encounterRequest(path, body) {
    const response = await pb.send(path, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
    });

    if (!response.success) {
        throw new Error(response.message || "Failed to save the encounter.");
    }

    return response.encounter;
}

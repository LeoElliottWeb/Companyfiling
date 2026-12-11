import { useCallback, useEffect, useState } from 'react';
import { emptyDraft } from '../../lib/cs01.js';

// The draft lives in sessionStorage only: it dies with the tab, it is never shared
// between devices, and the authentication code is never part of it.

const keyFor = (companyNumber) => `cf_cs01_draft_${companyNumber}`;

function read(companyNumber) {
    if (typeof window === 'undefined' || !companyNumber) return emptyDraft();
    try {
        const raw = window.sessionStorage.getItem(keyFor(companyNumber));
        if (!raw) return emptyDraft();
        return { ...emptyDraft(), ...JSON.parse(raw) };
    } catch {
        return emptyDraft();
    }
}

export default function useCs01Draft(companyNumber) {
    const [draft, setDraft] = useState(() => read(companyNumber));

    // Switching company must not show the previous company's answers.
    useEffect(() => {
        setDraft(read(companyNumber));
    }, [companyNumber]);

    const update = useCallback(
        (patch) => {
            setDraft((current) => {
                const changes = typeof patch === 'function' ? patch(current) : patch;
                const next = { ...current, ...changes };
                try {
                    window.sessionStorage.setItem(keyFor(companyNumber), JSON.stringify(next));
                } catch {
                    // Storage full or blocked: the answers still work for this render.
                }
                return next;
            });
        },
        [companyNumber]
    );

    const clear = useCallback(() => {
        try {
            window.sessionStorage.removeItem(keyFor(companyNumber));
        } catch {
            // Nothing to do.
        }
        setDraft(emptyDraft());
    }, [companyNumber]);

    return { draft, update, clear };
}

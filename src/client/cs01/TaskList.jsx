import React from 'react';
import { TASK_ORDER, TASK_STATUS, TASK_STATUS_LABEL, TASK_TITLES } from '../../lib/cs01.js';

const CHIP = {
    completed: 'cf-status-green',
    in_progress: 'cf-status-blue',
    not_started: 'cf-status-slate',
    cannot_start: 'cf-status-amber',
};

/** The six tasks, with the status the rules give them. */
export default function TaskList({ states, active, onSelect }) {
    return (
        <ol className="cf-task-list">
            {TASK_ORDER.map((id, index) => {
                const status = states[id] || TASK_STATUS.NOT_STARTED;
                const unavailable = status === TASK_STATUS.CANNOT_START;

                return (
                    <li key={id} className={`cf-task-row ${active === id ? 'is-active' : ''}`}>
                        <div className="cf-task-main">
                            <span className="cf-task-number" aria-hidden="true">
                                {index + 1}
                            </span>
                            <div>
                                <p className="cf-task-title">{TASK_TITLES[id]}</p>
                                <span className={`cf-status-chip ${CHIP[status]}`}>
                                    {TASK_STATUS_LABEL[status]}
                                </span>
                            </div>
                        </div>

                        <button
                            type="button"
                            className="cf-link-btn"
                            onClick={() => onSelect(id)}
                            disabled={unavailable}
                            aria-current={active === id ? 'step' : undefined}
                        >
                            {unavailable
                                ? 'Cannot start yet'
                                : status === TASK_STATUS.COMPLETED
                                  ? `Review ${TASK_TITLES[id].toLowerCase()}`
                                  : 'Open'}
                        </button>
                    </li>
                );
            })}
        </ol>
    );
}

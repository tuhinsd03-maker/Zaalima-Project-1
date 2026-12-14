const allowedTransitions = {
    pending: ["running", "failed"],
    running: ["completed", "compensating", "failed"],
    compensating: ["rolled_back", "failed"],
    completed: [],
    rolled_back: [],
    failed: []
};

const assertExecutionTransition = (currentStatus, nextStatus) => {
    const allowed = allowedTransitions[currentStatus] || [];

    if (!allowed.includes(nextStatus)) {
        throw new Error(
            `Invalid execution status transition: ${currentStatus} -> ${nextStatus}`
        );
    }
};

module.exports = { assertExecutionTransition };

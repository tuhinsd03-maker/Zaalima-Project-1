let internalToken;

const setSandboxInternalToken = (token) => {
    internalToken = token;
};

const getSandboxInternalToken = () => {
    if (!internalToken) throw new Error("Sandbox service is not initialized");
    return internalToken;
};

module.exports = { setSandboxInternalToken, getSandboxInternalToken };

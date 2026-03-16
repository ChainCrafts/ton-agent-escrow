export type AgentEscrowSdkErrorCode =
    | 'INVALID_ADDRESS'
    | 'INVALID_ESCROW_ID'
    | 'INVALID_AMOUNT'
    | 'INVALID_DEADLINE'
    | 'INVALID_TIMEOUT'
    | 'INVALID_DELIVERY'
    | 'MISSING_SENDER';

export class AgentEscrowSdkError extends Error {
    readonly code: AgentEscrowSdkErrorCode;

    constructor(code: AgentEscrowSdkErrorCode, message: string, options?: { cause?: unknown }) {
        super(message);
        this.name = 'AgentEscrowSdkError';
        this.code = code;
        if (options?.cause !== undefined) {
            (this as Error & { cause?: unknown }).cause = options.cause;
        }
    }
}

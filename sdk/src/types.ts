export type EscrowState =
    | 'Created'
    | 'Accepted'
    | 'Delivered'
    | 'Completed'
    | 'Refunded'
    | 'Disputed';

export interface EscrowTerms {
    requester: string;
    provider: string;
    amountNanoTon: bigint;
    jobId: string;
    taskUri: string;
    acceptanceDeadline: bigint;
    deliveryDeadline: bigint;
    approvalTimeoutSeconds: number;
}

export interface EscrowView extends EscrowTerms {
    state: EscrowState;
    deliveryHash?: string;
    deliveredAt?: bigint;
}

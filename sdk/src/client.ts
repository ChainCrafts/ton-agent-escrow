import type { EscrowTerms, EscrowView } from './types';

export class AgentEscrowClient {
    // Day 1 scaffold only. Methods are intentionally unimplemented.

    async createEscrow(_terms: EscrowTerms): Promise<string> {
        throw new Error('Not implemented: createEscrow');
    }

    async acceptEscrow(_escrowAddress: string): Promise<string> {
        throw new Error('Not implemented: acceptEscrow');
    }

    async submitDeliveryProof(_escrowAddress: string, _deliveryHash: string): Promise<string> {
        throw new Error('Not implemented: submitDeliveryProof');
    }

    async approveDelivery(_escrowAddress: string): Promise<string> {
        throw new Error('Not implemented: approveDelivery');
    }

    async claimTimeoutRelease(_escrowAddress: string): Promise<string> {
        throw new Error('Not implemented: claimTimeoutRelease');
    }

    async refundExpired(_escrowAddress: string): Promise<string> {
        throw new Error('Not implemented: refundExpired');
    }

    async getEscrow(_escrowAddress: string): Promise<EscrowView> {
        throw new Error('Not implemented: getEscrow');
    }
}

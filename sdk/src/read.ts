import type { AgentEscrowContext, EscrowId, EscrowRecord, EscrowStatus } from './types';
import { assertEscrowId, mapContractEscrow, statusFromCode } from './utils';

export async function readEscrowCount(context: AgentEscrowContext): Promise<bigint> {
    return await context.contract.getGetEscrowCount(context.provider);
}

export async function readEscrow(context: AgentEscrowContext, escrowId: EscrowId): Promise<EscrowRecord> {
    assertEscrowId(escrowId);
    const raw = await context.contract.getGetEscrow(context.provider, escrowId);
    return mapContractEscrow(raw);
}

export async function readEscrowStatus(context: AgentEscrowContext, escrowId: EscrowId): Promise<EscrowStatus> {
    const escrow = await readEscrow(context, escrowId);
    return statusFromCode(escrow.statusCode);
}

import { describe, expect, it } from '@jest/globals';
import {
    parseCheckContractStatusInput,
    parseProposeContractInput,
} from './schemas';

const VALID_PROVIDER = 'kQBLVeB4hRBL5xQh8mMtN0DB7WQz0dN0us9rbAiSlzZ4f4m9';

function buildValidProposeInput(overrides?: Partial<Record<string, unknown>>): Record<string, unknown> {
    return {
        providerAddress: VALID_PROVIDER,
        amountTon: '0.5',
        acceptDeadlineUnix: '1999999999',
        deliveryDeadlineUnix: '2000000300',
        approvalTimeoutSec: '300',
        taskType: 'schema-test',
        metadataHash: 'ipfs://schema-test',
        ...(overrides ?? {}),
    };
}

describe('MCP schema parsing', () => {
    it('rejects malformed TON providerAddress', () => {
        expect(() =>
            parseProposeContractInput(
                buildValidProposeInput({ providerAddress: 'not-a-ton-address' }),
            ),
        ).toThrow(/providerAddress is not a valid TON address/i);
    });

    it('rejects zero amountTon', () => {
        expect(() =>
            parseProposeContractInput(buildValidProposeInput({ amountTon: '0' })),
        ).toThrow(/amountTon must be greater than 0/i);
    });

    it('rejects invalid amountTon format', () => {
        expect(() =>
            parseProposeContractInput(buildValidProposeInput({ amountTon: 'abc' })),
        ).toThrow(/amountTon must be a positive TON decimal string\/number/i);
    });

    it('rejects deliveryDeadlineUnix <= acceptDeadlineUnix', () => {
        expect(() =>
            parseProposeContractInput(
                buildValidProposeInput({
                    acceptDeadlineUnix: '2000000300',
                    deliveryDeadlineUnix: '2000000300',
                }),
            ),
        ).toThrow(/deliveryDeadlineUnix must be greater than acceptDeadlineUnix/i);
    });

    it('rejects invalid escrowId parsing for check_contract_status', () => {
        expect(() => parseCheckContractStatusInput({ escrowId: '0' })).toThrow(/escrowId must be > 0/i);
    });
});

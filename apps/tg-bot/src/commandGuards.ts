import { Address } from '@ton/core';

export class CommandGuardError extends Error {
    readonly code: 'INVALID_PROVIDER_ADDRESS' | 'PROVIDER_ADDRESS_MISMATCH';

    constructor(code: 'INVALID_PROVIDER_ADDRESS' | 'PROVIDER_ADDRESS_MISMATCH', message: string) {
        super(message);
        this.name = 'CommandGuardError';
        this.code = code;
    }
}

function parseAddressOrThrow(value: string, fieldName: string): Address {
    const trimmed = value.trim();
    try {
        return Address.parse(trimmed);
    } catch {
        throw new CommandGuardError('INVALID_PROVIDER_ADDRESS', `${fieldName} is not a valid TON address.`);
    }
}

export function assertProviderAddressMatchesRuntimeProvider(
    providerAddress: string,
    expectedRuntimeProviderAddress: string,
): void {
    const requestedProvider = parseAddressOrThrow(providerAddress, 'providerAddress');
    const expectedProvider = parseAddressOrThrow(expectedRuntimeProviderAddress, 'runtime provider address');

    if (!requestedProvider.equals(expectedProvider)) {
        throw new CommandGuardError(
            'PROVIDER_ADDRESS_MISMATCH',
            `providerAddress must match the configured provider wallet (${expectedProvider.toString()}).`,
        );
    }
}

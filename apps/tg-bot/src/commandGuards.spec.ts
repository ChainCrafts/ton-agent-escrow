/// <reference types="jest" />

import { assertProviderAddressMatchesRuntimeProvider } from './commandGuards';

describe('command guards', () => {
    it('accepts matching provider address', () => {
        expect(() =>
            assertProviderAddressMatchesRuntimeProvider(
                'EQCPzMmEi77L0XcxwCiv1p6BCoIsObp5-iooZ4oemqjABkBk',
                'EQCPzMmEi77L0XcxwCiv1p6BCoIsObp5-iooZ4oemqjABkBk',
            ),
        ).not.toThrow();
    });

    it('rejects provider address mismatch', () => {
        expect(() =>
            assertProviderAddressMatchesRuntimeProvider(
                'EQDtQpZ0Txd68TE58jGiQDl2aum3vFGFM03kblW-vGIlWI3G',
                'EQCPzMmEi77L0XcxwCiv1p6BCoIsObp5-iooZ4oemqjABkBk',
            ),
        ).toThrow(/configured provider wallet/i);
    });

    it('rejects invalid provider address input', () => {
        expect(() => assertProviderAddressMatchesRuntimeProvider('not-an-address', 'EQCPzMmEi77L0XcxwCiv1p6BCoIsObp5-iooZ4oemqjABkBk')).toThrow(
            /not a valid TON address/i,
        );
    });
});

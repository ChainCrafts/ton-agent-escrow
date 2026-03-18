/// <reference types="jest" />

import os from 'os';
import path from 'path';
import { mkdtemp, readFile, rm } from 'fs/promises';
import { AccessControl } from './accessControl';

describe('AccessControl', () => {
    let tempDir: string;
    let bindingsPath: string;

    beforeEach(async () => {
        tempDir = await mkdtemp(path.join(os.tmpdir(), 'agent-escrow-tg-bot-access-'));
        bindingsPath = path.join(tempDir, 'role-bindings.json');
    });

    afterEach(async () => {
        await rm(tempDir, { recursive: true, force: true });
    });

    it('bootstraps missing file and returns empty bindings', async () => {
        const access = new AccessControl(bindingsPath);
        const bindings = await access.getChatBindings(1001);
        expect(bindings).toEqual({
            requesterUserId: null,
            providerUserId: null,
        });

        const persisted = JSON.parse(await readFile(bindingsPath, 'utf8')) as { version: number; chats: object };
        expect(persisted.version).toBe(1);
        expect(persisted.chats).toEqual({});
    });

    it('allows self-claim when role is empty and persists across instances', async () => {
        const access = new AccessControl(bindingsPath);
        const first = await access.bindSelf(2002, 11, 'requester');
        const second = await access.bindSelf(2002, 22, 'provider');

        expect(first.changed).toBe(true);
        expect(second.changed).toBe(true);
        expect(second.bindings).toEqual({
            requesterUserId: 11,
            providerUserId: 22,
        });

        const reloaded = new AccessControl(bindingsPath);
        await expect(reloaded.getChatBindings(2002)).resolves.toEqual({
            requesterUserId: 11,
            providerUserId: 22,
        });
    });

    it('rejects duplicate claim by another user', async () => {
        const access = new AccessControl(bindingsPath);
        await access.bindSelf(3003, 44, 'requester');

        await expect(access.bindSelf(3003, 45, 'requester')).rejects.toMatchObject({
            code: 'ROLE_ALREADY_BOUND',
        });
    });

    it('rejects same user claiming both requester and provider in one chat', async () => {
        const access = new AccessControl(bindingsPath);
        await access.bindSelf(4004, 77, 'requester');

        await expect(access.bindSelf(4004, 77, 'provider')).rejects.toMatchObject({
            code: 'ROLE_CONFLICT_SAME_USER',
        });
    });

    it('only allows role holder to unbind', async () => {
        const access = new AccessControl(bindingsPath);
        await access.bindSelf(5005, 88, 'provider');

        await expect(access.unbindSelf(5005, 89, 'provider')).rejects.toMatchObject({
            code: 'ROLE_UNBIND_FORBIDDEN',
        });

        const unbound = await access.unbindSelf(5005, 88, 'provider');
        expect(unbound.changed).toBe(true);
        expect(unbound.bindings).toEqual({
            requesterUserId: null,
            providerUserId: null,
        });
    });

    it('enforces role checks for requester/provider commands', async () => {
        const access = new AccessControl(bindingsPath);
        await access.bindSelf(6006, 101, 'requester');
        await access.bindSelf(6006, 202, 'provider');

        await expect(access.assertRole(6006, 101, 'requester')).resolves.toBeUndefined();
        await expect(access.assertRole(6006, 202, 'provider')).resolves.toBeUndefined();
        await expect(access.assertRole(6006, 303, 'requester')).rejects.toMatchObject({
            code: 'ROLE_FORBIDDEN',
        });
        await expect(access.assertRole(6006, 303, 'provider')).rejects.toMatchObject({
            code: 'ROLE_FORBIDDEN',
        });
    });

    it('applies status reader rule for roles and group-admin override only', async () => {
        const access = new AccessControl(bindingsPath);
        await access.bindSelf(7007, 111, 'requester');
        await access.bindSelf(7007, 222, 'provider');

        await expect(
            access.assertStatusReader(7007, 111, {
                chatType: 'private',
                isAdmin: false,
            }),
        ).resolves.toBeUndefined();

        await expect(
            access.assertStatusReader(7007, 999, {
                chatType: 'group',
                isAdmin: true,
            }),
        ).resolves.toBeUndefined();

        await expect(
            access.assertStatusReader(7007, 999, {
                chatType: 'group',
                isAdmin: false,
            }),
        ).rejects.toMatchObject({
            code: 'STATUS_READ_FORBIDDEN',
        });

        await expect(
            access.assertStatusReader(7007, 999, {
                chatType: 'private',
                isAdmin: true,
            }),
        ).rejects.toMatchObject({
            code: 'STATUS_READ_FORBIDDEN',
        });
    });
});

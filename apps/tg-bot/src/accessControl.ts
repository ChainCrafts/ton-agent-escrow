import path from 'path';
import { mkdir, readFile, rename, writeFile } from 'fs/promises';

export type EscrowRole = 'requester' | 'provider';
export type TelegramChatType = 'private' | 'group' | 'supergroup' | 'channel' | string;

export interface ChatRoleBindings {
    requesterUserId: number | null;
    providerUserId: number | null;
}

export interface StatusReaderContext {
    chatType: TelegramChatType;
    isAdmin: boolean;
}

type PersistedChatRoleBindings = {
    requesterUserId?: number;
    providerUserId?: number;
};

type PersistedBindingsFile = {
    version: 1;
    chats: Record<string, PersistedChatRoleBindings>;
};

export type AccessControlErrorCode =
    | 'INVALID_CHAT_ID'
    | 'INVALID_USER_ID'
    | 'BINDINGS_FILE_INVALID'
    | 'ROLE_ALREADY_BOUND'
    | 'ROLE_NOT_BOUND'
    | 'ROLE_FORBIDDEN'
    | 'ROLE_CONFLICT_SAME_USER'
    | 'ROLE_UNBIND_FORBIDDEN'
    | 'STATUS_READ_FORBIDDEN';

export class AccessControlError extends Error {
    readonly code: AccessControlErrorCode;

    constructor(code: AccessControlErrorCode, message: string) {
        super(message);
        this.name = 'AccessControlError';
        this.code = code;
    }
}

const DEFAULT_BINDINGS_RELATIVE_PATH = '../data/role-bindings.json';

function defaultBindingsPath(): string {
    return path.resolve(__dirname, DEFAULT_BINDINGS_RELATIVE_PATH);
}

export function resolveBindingsPath(env: NodeJS.ProcessEnv = process.env): string {
    const raw = env.AGENT_ESCROW_BINDINGS_PATH?.trim();
    if (!raw) {
        return defaultBindingsPath();
    }
    return path.isAbsolute(raw) ? raw : path.resolve(process.cwd(), raw);
}

function normalizeChatId(chatId: number | string): string {
    if (typeof chatId === 'number') {
        if (!Number.isInteger(chatId)) {
            throw new AccessControlError('INVALID_CHAT_ID', `chatId must be an integer. Received ${String(chatId)}`);
        }
        return chatId.toString();
    }

    const trimmed = chatId.trim();
    if (!/^-?\d+$/.test(trimmed)) {
        throw new AccessControlError('INVALID_CHAT_ID', `chatId must be a numeric string. Received "${chatId}"`);
    }
    return trimmed;
}

function normalizeUserId(userId: number): number {
    if (!Number.isInteger(userId) || userId <= 0) {
        throw new AccessControlError('INVALID_USER_ID', `userId must be a positive integer. Received ${String(userId)}`);
    }
    return userId;
}

function toChatBindings(input?: PersistedChatRoleBindings): ChatRoleBindings {
    return {
        requesterUserId: input?.requesterUserId ?? null,
        providerUserId: input?.providerUserId ?? null,
    };
}

function roleField(role: EscrowRole): keyof PersistedChatRoleBindings {
    return role === 'requester' ? 'requesterUserId' : 'providerUserId';
}

function otherRoleField(role: EscrowRole): keyof PersistedChatRoleBindings {
    return role === 'requester' ? 'providerUserId' : 'requesterUserId';
}

function isValidOptionalUserId(value: unknown): value is number | undefined {
    return value === undefined || (typeof value === 'number' && Number.isInteger(value) && value > 0);
}

function parseBindingsFile(raw: string): PersistedBindingsFile {
    let parsed: unknown;
    try {
        parsed = JSON.parse(raw);
    } catch (error) {
        throw new AccessControlError(
            'BINDINGS_FILE_INVALID',
            `Bindings file is not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
        );
    }

    if (
        typeof parsed !== 'object' ||
        parsed === null ||
        (parsed as { version?: unknown }).version !== 1 ||
        typeof (parsed as { chats?: unknown }).chats !== 'object' ||
        (parsed as { chats?: unknown }).chats === null ||
        Array.isArray((parsed as { chats?: unknown }).chats)
    ) {
        throw new AccessControlError(
            'BINDINGS_FILE_INVALID',
            'Bindings file must match shape: { "version": 1, "chats": { ... } }',
        );
    }

    const chatsRaw = (parsed as { chats: Record<string, unknown> }).chats;
    const chats: Record<string, PersistedChatRoleBindings> = {};

    for (const [chatId, value] of Object.entries(chatsRaw)) {
        if (typeof value !== 'object' || value === null || Array.isArray(value)) {
            throw new AccessControlError(
                'BINDINGS_FILE_INVALID',
                `Bindings file chat entry "${chatId}" must be an object`,
            );
        }

        const chatValue = value as { requesterUserId?: unknown; providerUserId?: unknown };
        if (
            !isValidOptionalUserId(chatValue.requesterUserId) ||
            !isValidOptionalUserId(chatValue.providerUserId)
        ) {
            throw new AccessControlError(
                'BINDINGS_FILE_INVALID',
                `Bindings file chat entry "${chatId}" has invalid requester/provider user id`,
            );
        }

        if (
            chatValue.requesterUserId !== undefined &&
            chatValue.providerUserId !== undefined &&
            chatValue.requesterUserId === chatValue.providerUserId
        ) {
            throw new AccessControlError(
                'BINDINGS_FILE_INVALID',
                `Bindings file chat entry "${chatId}" assigns requester/provider to the same user`,
            );
        }

        chats[chatId] = {
            requesterUserId: chatValue.requesterUserId,
            providerUserId: chatValue.providerUserId,
        };
    }

    return {
        version: 1,
        chats,
    };
}

export class AccessControl {
    private readonly bindingsPath: string;
    private state: PersistedBindingsFile | null = null;
    private writeChain: Promise<void> = Promise.resolve();

    constructor(bindingsPath: string = resolveBindingsPath()) {
        this.bindingsPath = bindingsPath;
    }

    get storagePath(): string {
        return this.bindingsPath;
    }

    async getChatBindings(chatId: number | string): Promise<ChatRoleBindings> {
        const key = normalizeChatId(chatId);
        const state = await this.ensureLoaded();
        return toChatBindings(state.chats[key]);
    }

    async isRoleHolder(chatId: number | string, userId: number, role: EscrowRole): Promise<boolean> {
        const key = normalizeChatId(chatId);
        const normalizedUserId = normalizeUserId(userId);
        const state = await this.ensureLoaded();
        return state.chats[key]?.[roleField(role)] === normalizedUserId;
    }

    async assertRole(chatId: number | string, userId: number, role: EscrowRole): Promise<void> {
        const key = normalizeChatId(chatId);
        const normalizedUserId = normalizeUserId(userId);
        const state = await this.ensureLoaded();
        const holder = state.chats[key]?.[roleField(role)];

        if (holder === undefined) {
            throw new AccessControlError('ROLE_NOT_BOUND', `Role "${role}" is not bound in this chat yet.`);
        }
        if (holder !== normalizedUserId) {
            throw new AccessControlError('ROLE_FORBIDDEN', `Only the bound "${role}" can run this command.`);
        }
    }

    async assertStatusReader(chatId: number | string, userId: number, context: StatusReaderContext): Promise<void> {
        const key = normalizeChatId(chatId);
        const normalizedUserId = normalizeUserId(userId);
        const state = await this.ensureLoaded();
        const bindings = state.chats[key];

        const isRoleReader =
            bindings?.requesterUserId === normalizedUserId || bindings?.providerUserId === normalizedUserId;
        const canUseAdminOverride =
            (context.chatType === 'group' || context.chatType === 'supergroup') && context.isAdmin;

        if (!isRoleReader && !canUseAdminOverride) {
            throw new AccessControlError(
                'STATUS_READ_FORBIDDEN',
                'Only bound requester/provider can read status in this chat. Group admins are allowed as override.',
            );
        }
    }

    async bindSelf(chatId: number | string, userId: number, role: EscrowRole): Promise<{ bindings: ChatRoleBindings; changed: boolean }> {
        const key = normalizeChatId(chatId);
        const normalizedUserId = normalizeUserId(userId);
        const state = await this.ensureLoaded();

        const entry = state.chats[key] ?? {};
        const field = roleField(role);
        const otherField = otherRoleField(role);
        const currentHolder = entry[field];
        const otherRoleHolder = entry[otherField];

        if (otherRoleHolder === normalizedUserId) {
            throw new AccessControlError(
                'ROLE_CONFLICT_SAME_USER',
                'Requester and provider roles must belong to different users in the same chat.',
            );
        }

        if (currentHolder !== undefined && currentHolder !== normalizedUserId) {
            throw new AccessControlError(
                'ROLE_ALREADY_BOUND',
                `Role "${role}" is already bound to another user in this chat.`,
            );
        }

        if (currentHolder === normalizedUserId) {
            return {
                bindings: toChatBindings(entry),
                changed: false,
            };
        }

        entry[field] = normalizedUserId;
        state.chats[key] = entry;
        await this.persistState();

        return {
            bindings: toChatBindings(entry),
            changed: true,
        };
    }

    async unbindSelf(chatId: number | string, userId: number, role: EscrowRole): Promise<{ bindings: ChatRoleBindings; changed: boolean }> {
        const key = normalizeChatId(chatId);
        const normalizedUserId = normalizeUserId(userId);
        const state = await this.ensureLoaded();

        const entry = state.chats[key];
        const field = roleField(role);
        const currentHolder = entry?.[field];

        if (currentHolder === undefined) {
            throw new AccessControlError('ROLE_NOT_BOUND', `Role "${role}" is not currently bound in this chat.`);
        }

        if (currentHolder !== normalizedUserId) {
            throw new AccessControlError(
                'ROLE_UNBIND_FORBIDDEN',
                `Only the currently bound "${role}" can release this role.`,
            );
        }

        delete entry[field];
        if (entry.requesterUserId === undefined && entry.providerUserId === undefined) {
            delete state.chats[key];
        } else {
            state.chats[key] = entry;
        }
        await this.persistState();

        return {
            bindings: toChatBindings(state.chats[key]),
            changed: true,
        };
    }

    private async ensureLoaded(): Promise<PersistedBindingsFile> {
        if (this.state) {
            return this.state;
        }

        try {
            const raw = await readFile(this.bindingsPath, 'utf8');
            this.state = parseBindingsFile(raw);
            return this.state;
        } catch (error) {
            const asNodeError = error as NodeJS.ErrnoException;
            if (asNodeError.code === 'ENOENT') {
                this.state = {
                    version: 1,
                    chats: {},
                };
                await this.persistState();
                return this.state;
            }

            if (error instanceof AccessControlError) {
                throw error;
            }

            throw new AccessControlError(
                'BINDINGS_FILE_INVALID',
                `Unable to load bindings file: ${error instanceof Error ? error.message : String(error)}`,
            );
        }
    }

    private async persistState(): Promise<void> {
        if (!this.state) {
            return;
        }

        const write = async () => {
            await mkdir(path.dirname(this.bindingsPath), { recursive: true });

            const payload = `${JSON.stringify(this.state, null, 2)}\n`;
            const tempPath = `${this.bindingsPath}.tmp-${process.pid}-${Date.now()}-${Math.random()
                .toString(16)
                .slice(2)}`;

            await writeFile(tempPath, payload, 'utf8');
            await rename(tempPath, this.bindingsPath);
        };

        this.writeChain = this.writeChain.then(write, write);
        await this.writeChain;
    }
}

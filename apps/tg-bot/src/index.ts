import 'dotenv/config';
import TelegramBot from 'node-telegram-bot-api';
import { createRuntime } from '@agent-escrow/mcp-server/src/runtime';
import { executeTool, type ToolResult } from '@agent-escrow/mcp-server/src/tools';
import {
    AccessControl,
    AccessControlError,
    type ChatRoleBindings,
    type EscrowRole,
    resolveBindingsPath,
} from './accessControl';
import { assertProviderAddressMatchesRuntimeProvider, CommandGuardError } from './commandGuards';

type Runtime = Awaited<ReturnType<typeof createRuntime>>;
type ToolSuccess = Extract<ToolResult, { success: true }>;
type ToolFailure = Extract<ToolResult, { success: false }>;

const DEFAULT_ACCEPT_WINDOW_SEC = 3600;
const DEFAULT_DELIVERY_WINDOW_SEC = 86_400;
const DEFAULT_APPROVAL_TIMEOUT_SEC = 259_200;
const DIVIDER = '────────────────';

const USAGE = {
    create: 'Usage: /create <providerAddress> <amountTon> <taskType> <metadataHash>',
    status: 'Usage: /status <escrowId>',
    accept: 'Usage: /accept <escrowId>',
    deliver: 'Usage: /deliver <escrowId> <deliveryHash> <deliveryUri>',
    finalize: 'Usage: /finalize <escrowId>',
    bindRequester: 'Usage: /bind_requester',
    bindProvider: 'Usage: /bind_provider',
    unbindRequester: 'Usage: /unbind_requester',
    unbindProvider: 'Usage: /unbind_provider',
    roles: 'Usage: /roles',
} as const;

const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
if (!token) {
    console.error('Missing TELEGRAM_BOT_TOKEN environment variable.');
    process.exit(1);
}

const bot = new TelegramBot(token, { polling: true });
const accessControl = new AccessControl(resolveBindingsPath());

let runtimePromise: Promise<Runtime> | null = null;

async function getRuntime(): Promise<Runtime> {
    if (!runtimePromise) {
        runtimePromise = createRuntime().then((runtime) => {
            console.log(
                `[Runtime] Initialized network=${runtime.network} contract=${runtime.contractAddress} requester=${runtime.requesterAddress} provider=${runtime.providerAddress}`,
            );
            return runtime;
        });
    }
    return runtimePromise;
}

function parseCommand(text: string | undefined): { command: string; args: string[] } | null {
    if (!text) {
        return null;
    }

    const tokens = text.trim().split(/\s+/).filter((token) => token.length > 0);
    if (tokens.length === 0) {
        return null;
    }

    const command = tokens[0].split('@')[0].toLowerCase();
    return {
        command,
        args: tokens.slice(1),
    };
}

function roleTitle(role: EscrowRole): string {
    return role === 'requester' ? 'Requester' : 'Provider';
}

function roleBindCommand(role: EscrowRole): string {
    return role === 'requester' ? '/bind_requester' : '/bind_provider';
}

function roleUnbindCommand(role: EscrowRole): string {
    return role === 'requester' ? '/unbind_requester' : '/unbind_provider';
}

function readCommandUserId(msg: TelegramBot.Message): number {
    const userId = msg.from?.id;
    if (userId === undefined || !Number.isInteger(userId) || userId <= 0) {
        throw new Error('Could not determine your Telegram user identity for this command.');
    }
    return userId;
}

function roleHolderSummary(bindings: ChatRoleBindings, role: EscrowRole, callerUserId: number): string {
    const holder = role === 'requester' ? bindings.requesterUserId : bindings.providerUserId;
    if (holder === null) {
        return 'unbound';
    }
    return holder === callerUserId ? `${holder} (you)` : `${holder}`;
}

function bindingsCard(bindings: ChatRoleBindings, callerUserId: number): string {
    return [
        `<b>Requester</b>: <code>${escapeHtml(roleHolderSummary(bindings, 'requester', callerUserId))}</code>`,
        `<b>Provider</b>: <code>${escapeHtml(roleHolderSummary(bindings, 'provider', callerUserId))}</code>`,
    ].join('\n');
}

function describeAccessControlError(error: AccessControlError, role?: EscrowRole): string {
    switch (error.code) {
        case 'ROLE_NOT_BOUND':
            return role
                ? `No ${role} is bound in this chat. Bind it first with ${roleBindCommand(role)}.`
                : 'No role binding exists yet for this action.';
        case 'ROLE_FORBIDDEN':
            return role
                ? `Only the bound ${role} can run this command.`
                : 'You are not authorized for this action.';
        case 'ROLE_ALREADY_BOUND':
            return role
                ? `${roleTitle(role)} role is already bound to another user.`
                : 'This role is already bound to another user.';
        case 'ROLE_CONFLICT_SAME_USER':
            return 'Requester and provider must be different users in the same chat.';
        case 'ROLE_UNBIND_FORBIDDEN':
            return role
                ? `Only the currently bound ${role} can release this role.`
                : 'Only the role holder can unbind this role.';
        case 'STATUS_READ_FORBIDDEN':
            return 'Status is restricted to bound requester/provider. Group admins are allowed as override.';
        case 'BINDINGS_FILE_INVALID':
            return `Role binding storage error: ${error.message}`;
        default:
            return error.message;
    }
}

async function isGroupAdmin(msg: TelegramBot.Message): Promise<boolean> {
    if (msg.chat.type !== 'group' && msg.chat.type !== 'supergroup') {
        return false;
    }
    const userId = msg.from?.id;
    if (userId === undefined || !Number.isInteger(userId) || userId <= 0) {
        return false;
    }

    try {
        const admins = await bot.getChatAdministrators(msg.chat.id);
        return admins.some((admin) => admin.user.id === userId);
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.error(`[AdminCheck] chat=${msg.chat.id} failed: ${message}`);
        return false;
    }
}

async function ensureRoleAccess(msg: TelegramBot.Message, role: EscrowRole): Promise<boolean> {
    const userId = readCommandUserId(msg);
    try {
        await accessControl.assertRole(msg.chat.id, userId, role);
        return true;
    } catch (error) {
        if (!(error instanceof AccessControlError)) {
            throw error;
        }
        const bindings = await accessControl.getChatBindings(msg.chat.id);
        await sendHtml(
            msg.chat.id,
            [
                '⛔ <b>Access Denied</b>',
                DIVIDER,
                escapeHtml(describeAccessControlError(error, role)),
                '',
                bindingsCard(bindings, userId),
                '',
                `Try <code>${roleBindCommand(role)}</code> or <code>/roles</code>.`,
            ].join('\n'),
        );
        return false;
    }
}

async function ensureStatusReadAccess(msg: TelegramBot.Message): Promise<boolean> {
    const userId = readCommandUserId(msg);
    const isAdmin = await isGroupAdmin(msg);
    try {
        await accessControl.assertStatusReader(msg.chat.id, userId, {
            chatType: msg.chat.type,
            isAdmin,
        });
        return true;
    } catch (error) {
        if (!(error instanceof AccessControlError)) {
            throw error;
        }
        const bindings = await accessControl.getChatBindings(msg.chat.id);
        await sendHtml(
            msg.chat.id,
            [
                '⛔ <b>Status Access Denied</b>',
                DIVIDER,
                escapeHtml(describeAccessControlError(error)),
                '',
                bindingsCard(bindings, userId),
                '',
                'Use <code>/roles</code> to inspect bindings.',
            ].join('\n'),
        );
        return false;
    }
}

function escapeHtml(value: unknown): string {
    return String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function shortAddress(value: unknown): string {
    if (typeof value !== 'string' || value.length === 0) {
        return 'n/a';
    }
    if (value.length <= 12) {
        return value;
    }
    return `${value.slice(0, 6)}...${value.slice(-6)}`;
}

function formatNanoTon(value: unknown): string {
    try {
        const nano =
            typeof value === 'bigint'
                ? value
                : typeof value === 'number'
                  ? BigInt(Math.trunc(value))
                  : typeof value === 'string'
                    ? BigInt(value)
                    : null;
        if (nano === null) {
            return 'n/a';
        }

        const base = 1_000_000_000n;
        const whole = nano / base;
        const fraction = nano % base;
        if (fraction === 0n) {
            return `${whole.toString()} TON`;
        }
        const fractionText = fraction.toString().padStart(9, '0').replace(/0+$/, '');
        return `${whole.toString()}.${fractionText} TON`;
    } catch {
        return 'n/a';
    }
}

function statusBadge(status: unknown): string {
    const normalized = String(status ?? 'Unknown');
    const iconMap: Record<string, string> = {
        Created: '🟡',
        Accepted: '🔵',
        Delivered: '🟣',
        Completed: '🟢',
        Refunded: '⚪️',
        Unknown: '⚫️',
    };
    const icon = iconMap[normalized] ?? '⚫️';
    return `${icon} ${escapeHtml(normalized)}`;
}

function summarizeReason(result: ToolFailure): string {
    const base = (result.summary?.trim() || result.error.message || 'Unknown failure').trim();
    if (base.length <= 260) {
        return base;
    }
    return `${base.slice(0, 257)}...`;
}

function failureHint(result: ToolFailure, action: string): string {
    switch (result.error.code) {
        case 'VALIDATION_ERROR':
            return 'Check command arguments and try again. Use /help for command syntax.';
        case 'INVALID_STATE_TRANSITION':
            return 'Run /status <escrowId> and execute the next valid lifecycle step.';
        case 'ESCROW_COUNT_CONFIRMATION_FAILED':
        case 'STATE_CONFIRMATION_FAILED':
            return 'The transaction may still be finalizing. Wait a few seconds and retry /status.';
        default:
            return `Retry ${action} or inspect current state with /status <escrowId>.`;
    }
}

function nextCommandForAction(nextAction: unknown, escrowId: string): string | null {
    switch (nextAction) {
        case 'accept_contract':
            return `/accept ${escrowId}`;
        case 'submit_delivery':
            return `/deliver ${escrowId} <deliveryHash> <deliveryUri>`;
        case 'finalize_payment':
            return `/finalize ${escrowId}`;
        case 'check_contract_status':
            return `/status ${escrowId}`;
        default:
            return null;
    }
}

function deliveryUriSummary(value: unknown): string {
    if (typeof value !== 'string' || value.trim().length === 0) {
        return 'n/a';
    }

    const trimmed = value.trim();
    if (trimmed.length <= 72) {
        return trimmed;
    }
    return `${trimmed.slice(0, 69)}...`;
}

async function sendHtml(chatId: number, html: string): Promise<void> {
    await bot.sendMessage(chatId, html, {
        parse_mode: 'HTML',
        disable_web_page_preview: true,
    });
}

function helpMessage(): string {
    return [
        '🚀 <b>AgentEscrow · Demo Bot</b>',
        'Thin Telegram surface over <b>MCP → SDK → TON Contract</b>.',
        '',
        '🔐 <b>Access Model</b>',
        'Roles are bound per chat and enforced before on-chain actions.',
        `<code>/bind_requester</code> and <code>/bind_provider</code> claim roles for your Telegram user.`,
        '<code>/status</code> is limited to bound roles (group admins also allowed).',
        '',
        `🧭 <b>One-Minute Flow</b>`,
        `1) <code>/create &lt;provider&gt; &lt;amountTon&gt; &lt;taskType&gt; &lt;metadataHash&gt;</code>`,
        `2) <code>/accept &lt;escrowId&gt;</code>`,
        `3) <code>/deliver &lt;escrowId&gt; &lt;deliveryHash&gt; &lt;deliveryUri&gt;</code>`,
        `4) <code>/finalize &lt;escrowId&gt;</code>`,
        `5) <code>/status &lt;escrowId&gt;</code>`,
        '',
        `📚 <b>Commands</b>`,
        `<code>/help</code>`,
        `<code>/status &lt;escrowId&gt;</code>`,
        `<code>/create &lt;providerAddress&gt; &lt;amountTon&gt; &lt;taskType&gt; &lt;metadataHash&gt;</code>`,
        `<code>/accept &lt;escrowId&gt;</code>`,
        `<code>/deliver &lt;escrowId&gt; &lt;deliveryHash&gt; &lt;deliveryUri&gt;</code>`,
        `<code>/finalize &lt;escrowId&gt;</code>`,
        `<code>/bind_requester</code>`,
        `<code>/bind_provider</code>`,
        `<code>/unbind_requester</code>`,
        `<code>/unbind_provider</code>`,
        `<code>/roles</code>`,
    ].join('\n');
}

function formatFailureCard(title: string, action: string, result: ToolFailure): string {
    const reason = summarizeReason(result);
    return [
        `⚠️ <b>${escapeHtml(title)}</b>`,
        DIVIDER,
        `<b>Action</b>: <code>${escapeHtml(action)}</code>`,
        `<b>Error Code</b>: <code>${escapeHtml(result.error.code)}</code>`,
        `<b>Reason</b>: ${escapeHtml(reason)}`,
        '',
        `💡 <b>Next</b>: ${escapeHtml(failureHint(result, action))}`,
    ].join('\n');
}

async function runTool(toolName: string, args: unknown, runtime?: Runtime): Promise<ToolResult> {
    const activeRuntime = runtime ?? (await getRuntime());
    return await executeTool(activeRuntime, toolName, args);
}

async function handleCommand(msg: TelegramBot.Message, handler: () => Promise<void>): Promise<void> {
    try {
        await handler();
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        await sendHtml(
            msg.chat.id,
            [
                '⚠️ <b>Unexpected Error</b>',
                DIVIDER,
                `${escapeHtml(message)}`,
                '',
                'Try <code>/help</code> or <code>/status &lt;escrowId&gt;</code>.',
            ].join('\n'),
        );
    }
}

function readEscrow(result: ToolSuccess): Record<string, unknown> {
    const escrow = result.escrow;
    if (escrow !== null && typeof escrow === 'object') {
        return escrow as Record<string, unknown>;
    }
    return {};
}

bot.onText(/^\/(?:start|help)(?:@[\w_]+)?(?:\s+.*)?$/, async (msg) => {
    await sendHtml(msg.chat.id, helpMessage());
});

bot.onText(/^\/roles(?:@[\w_]+)?(?:\s+.*)?$/, (msg) => {
    void handleCommand(msg, async () => {
        const parsed = parseCommand(msg.text);
        if (!parsed || parsed.command !== '/roles') {
            return;
        }

        const userId = readCommandUserId(msg);
        const bindings = await accessControl.getChatBindings(msg.chat.id);
        await sendHtml(
            msg.chat.id,
            [
                '👥 <b>Chat Role Bindings</b>',
                DIVIDER,
                bindingsCard(bindings, userId),
                '',
                `<b>You</b>: <code>${escapeHtml(String(userId))}</code>`,
                '',
                'Manage roles with <code>/bind_requester</code>, <code>/bind_provider</code>, <code>/unbind_requester</code>, <code>/unbind_provider</code>.',
            ].join('\n'),
        );
    });
});

bot.onText(/^\/bind_requester(?:@[\w_]+)?(?:\s+.*)?$/, (msg) => {
    void handleCommand(msg, async () => {
        const parsed = parseCommand(msg.text);
        if (!parsed || parsed.command !== '/bind_requester') {
            return;
        }

        const userId = readCommandUserId(msg);
        try {
            const result = await accessControl.bindSelf(msg.chat.id, userId, 'requester');
            await sendHtml(
                msg.chat.id,
                [
                    '🔐 <b>Requester Role Updated</b>',
                    DIVIDER,
                    result.changed
                        ? 'You are now bound as requester in this chat.'
                        : 'You are already the bound requester in this chat.',
                    '',
                    bindingsCard(result.bindings, userId),
                ].join('\n'),
            );
        } catch (error) {
            if (!(error instanceof AccessControlError)) {
                throw error;
            }
            const bindings = await accessControl.getChatBindings(msg.chat.id);
            await sendHtml(
                msg.chat.id,
                [
                    '⚠️ <b>Requester Bind Failed</b>',
                    DIVIDER,
                    escapeHtml(describeAccessControlError(error, 'requester')),
                    '',
                    bindingsCard(bindings, userId),
                    '',
                    `Use <code>${roleUnbindCommand('requester')}</code> if you currently hold this role.`,
                ].join('\n'),
            );
        }
    });
});

bot.onText(/^\/bind_provider(?:@[\w_]+)?(?:\s+.*)?$/, (msg) => {
    void handleCommand(msg, async () => {
        const parsed = parseCommand(msg.text);
        if (!parsed || parsed.command !== '/bind_provider') {
            return;
        }

        const userId = readCommandUserId(msg);
        try {
            const result = await accessControl.bindSelf(msg.chat.id, userId, 'provider');
            await sendHtml(
                msg.chat.id,
                [
                    '🔐 <b>Provider Role Updated</b>',
                    DIVIDER,
                    result.changed
                        ? 'You are now bound as provider in this chat.'
                        : 'You are already the bound provider in this chat.',
                    '',
                    bindingsCard(result.bindings, userId),
                ].join('\n'),
            );
        } catch (error) {
            if (!(error instanceof AccessControlError)) {
                throw error;
            }
            const bindings = await accessControl.getChatBindings(msg.chat.id);
            await sendHtml(
                msg.chat.id,
                [
                    '⚠️ <b>Provider Bind Failed</b>',
                    DIVIDER,
                    escapeHtml(describeAccessControlError(error, 'provider')),
                    '',
                    bindingsCard(bindings, userId),
                    '',
                    `Use <code>${roleUnbindCommand('provider')}</code> if you currently hold this role.`,
                ].join('\n'),
            );
        }
    });
});

bot.onText(/^\/unbind_requester(?:@[\w_]+)?(?:\s+.*)?$/, (msg) => {
    void handleCommand(msg, async () => {
        const parsed = parseCommand(msg.text);
        if (!parsed || parsed.command !== '/unbind_requester') {
            return;
        }

        const userId = readCommandUserId(msg);
        try {
            const result = await accessControl.unbindSelf(msg.chat.id, userId, 'requester');
            await sendHtml(
                msg.chat.id,
                [
                    '🔓 <b>Requester Role Released</b>',
                    DIVIDER,
                    'Requester role is now unbound in this chat.',
                    '',
                    bindingsCard(result.bindings, userId),
                ].join('\n'),
            );
        } catch (error) {
            if (!(error instanceof AccessControlError)) {
                throw error;
            }
            const bindings = await accessControl.getChatBindings(msg.chat.id);
            await sendHtml(
                msg.chat.id,
                [
                    '⚠️ <b>Requester Unbind Failed</b>',
                    DIVIDER,
                    escapeHtml(describeAccessControlError(error, 'requester')),
                    '',
                    bindingsCard(bindings, userId),
                ].join('\n'),
            );
        }
    });
});

bot.onText(/^\/unbind_provider(?:@[\w_]+)?(?:\s+.*)?$/, (msg) => {
    void handleCommand(msg, async () => {
        const parsed = parseCommand(msg.text);
        if (!parsed || parsed.command !== '/unbind_provider') {
            return;
        }

        const userId = readCommandUserId(msg);
        try {
            const result = await accessControl.unbindSelf(msg.chat.id, userId, 'provider');
            await sendHtml(
                msg.chat.id,
                [
                    '🔓 <b>Provider Role Released</b>',
                    DIVIDER,
                    'Provider role is now unbound in this chat.',
                    '',
                    bindingsCard(result.bindings, userId),
                ].join('\n'),
            );
        } catch (error) {
            if (!(error instanceof AccessControlError)) {
                throw error;
            }
            const bindings = await accessControl.getChatBindings(msg.chat.id);
            await sendHtml(
                msg.chat.id,
                [
                    '⚠️ <b>Provider Unbind Failed</b>',
                    DIVIDER,
                    escapeHtml(describeAccessControlError(error, 'provider')),
                    '',
                    bindingsCard(bindings, userId),
                ].join('\n'),
            );
        }
    });
});

bot.onText(/^\/create(?:@[\w_]+)?(?:\s+.*)?$/, (msg) => {
    void handleCommand(msg, async () => {
        const parsed = parseCommand(msg.text);
        if (!parsed || parsed.command !== '/create') {
            return;
        }

        if (!(await ensureRoleAccess(msg, 'requester'))) {
            return;
        }

        const [providerAddress, amountTon, taskType, ...metadataHashParts] = parsed.args;
        if (!providerAddress || !amountTon || !taskType || metadataHashParts.length === 0) {
            await sendHtml(
                msg.chat.id,
                [
                    'ℹ️ <b>Create Command</b>',
                    DIVIDER,
                    `<code>${escapeHtml(USAGE.create)}</code>`,
                ].join('\n'),
            );
            return;
        }

        const metadataHash = metadataHashParts.join(' ');
        const nowSec = Math.floor(Date.now() / 1000);
        const acceptDeadlineUnix = nowSec + DEFAULT_ACCEPT_WINDOW_SEC;
        const deliveryDeadlineUnix = nowSec + DEFAULT_DELIVERY_WINDOW_SEC;
        const runtime = await getRuntime();

        try {
            assertProviderAddressMatchesRuntimeProvider(providerAddress, runtime.providerAddress);
        } catch (error) {
            if (!(error instanceof CommandGuardError)) {
                throw error;
            }
            await sendHtml(
                msg.chat.id,
                [
                    '⚠️ <b>Create Blocked</b>',
                    DIVIDER,
                    escapeHtml(error.message),
                    '',
                    `<b>Expected provider wallet</b>: <code>${escapeHtml(runtime.providerAddress)}</code>`,
                    'Use the configured provider wallet to preserve requester/provider identity binding.',
                ].join('\n'),
            );
            return;
        }

        await sendHtml(msg.chat.id, '⏳ <b>Submitting escrow proposal...</b>');
        const result = await runTool('propose_contract', {
            providerAddress,
            amountTon,
            acceptDeadlineUnix,
            deliveryDeadlineUnix,
            approvalTimeoutSec: DEFAULT_APPROVAL_TIMEOUT_SEC,
            taskType,
            metadataHash,
        }, runtime);

        if (!result.success) {
            await sendHtml(msg.chat.id, formatFailureCard('Create Failed', 'propose_contract', result));
            return;
        }

        const escrowId = result.escrowId ?? 'n/a';
        const nextCommand = nextCommandForAction(result.nextSuggestedAction, escrowId);

        await sendHtml(
            msg.chat.id,
            [
                '🧾 <b>Escrow Created</b>',
                DIVIDER,
                `<b>Escrow ID</b>: <code>${escapeHtml(escrowId)}</code>`,
                `<b>Status</b>: ${statusBadge(result.status)}`,
                `<b>Amount</b>: <code>${escapeHtml(amountTon)} TON</code>`,
                `<b>Provider</b>: <code>${escapeHtml(shortAddress(providerAddress))}</code>`,
                `<b>Task Type</b>: <code>${escapeHtml(taskType)}</code>`,
                '',
                `✅ ${escapeHtml(result.summary)}`,
                nextCommand ? `➡️ <b>Next</b>: <code>${escapeHtml(nextCommand)}</code>` : '',
            ].join('\n'),
        );
    });
});

bot.onText(/^\/status(?:@[\w_]+)?(?:\s+.*)?$/, (msg) => {
    void handleCommand(msg, async () => {
        const parsed = parseCommand(msg.text);
        if (!parsed || parsed.command !== '/status') {
            return;
        }

        const [escrowId] = parsed.args;
        if (!escrowId) {
            await sendHtml(
                msg.chat.id,
                [
                    'ℹ️ <b>Status Command</b>',
                    DIVIDER,
                    `<code>${escapeHtml(USAGE.status)}</code>`,
                ].join('\n'),
            );
            return;
        }

        if (!(await ensureStatusReadAccess(msg))) {
            return;
        }

        await sendHtml(msg.chat.id, '⏳ <b>Reading escrow status...</b>');
        const result = await runTool('check_contract_status', { escrowId });
        if (!result.success) {
            await sendHtml(msg.chat.id, formatFailureCard('Status Check Failed', 'check_contract_status', result));
            return;
        }

        const escrow = readEscrow(result);
        const nextCommand = nextCommandForAction(result.nextSuggestedAction, result.escrowId ?? escrowId);
        const showAcceptDeadline =
            typeof escrow.acceptDeadline === 'string' &&
            escrow.acceptDeadline.length > 0 &&
            String(result.status) === 'Created';
        const showDeliveryDeadline =
            typeof escrow.deliveryDeadline === 'string' &&
            escrow.deliveryDeadline.length > 0 &&
            (String(result.status) === 'Created' || String(result.status) === 'Accepted');

        const lines = [
            '📊 <b>Escrow Snapshot</b>',
            DIVIDER,
            `<b>Escrow ID</b>: <code>${escapeHtml(result.escrowId ?? escrowId)}</code>`,
            `<b>Status</b>: ${statusBadge(result.status)}`,
            `<b>Requester</b>: <code>${escapeHtml(shortAddress(escrow.requester))}</code>`,
            `<b>Provider</b>: <code>${escapeHtml(shortAddress(escrow.provider))}</code>`,
            `<b>Amount</b>: <code>${escapeHtml(formatNanoTon(escrow.amount))}</code>`,
            `<b>Task Type</b>: <code>${escapeHtml(typeof escrow.taskType === 'string' ? escrow.taskType : 'n/a')}</code>`,
            `<b>Delivery URI</b>: <code>${escapeHtml(deliveryUriSummary(escrow.deliveryUri))}</code>`,
        ];

        if (showAcceptDeadline) {
            lines.push(`<b>Accept Deadline</b>: <code>${escapeHtml(String(escrow.acceptDeadline))}</code>`);
        }
        if (showDeliveryDeadline) {
            lines.push(`<b>Delivery Deadline</b>: <code>${escapeHtml(String(escrow.deliveryDeadline))}</code>`);
        }
        if (nextCommand) {
            lines.push('', `➡️ <b>Next</b>: <code>${escapeHtml(nextCommand)}</code>`);
        }

        await sendHtml(
            msg.chat.id,
            lines.join('\n'),
        );
    });
});

bot.onText(/^\/accept(?:@[\w_]+)?(?:\s+.*)?$/, (msg) => {
    void handleCommand(msg, async () => {
        const parsed = parseCommand(msg.text);
        if (!parsed || parsed.command !== '/accept') {
            return;
        }

        if (!(await ensureRoleAccess(msg, 'provider'))) {
            return;
        }

        const [escrowId] = parsed.args;
        if (!escrowId) {
            await sendHtml(
                msg.chat.id,
                [
                    'ℹ️ <b>Accept Command</b>',
                    DIVIDER,
                    `<code>${escapeHtml(USAGE.accept)}</code>`,
                ].join('\n'),
            );
            return;
        }

        await sendHtml(msg.chat.id, '⏳ <b>Accepting escrow...</b>');
        const result = await runTool('accept_contract', { escrowId });
        if (!result.success) {
            await sendHtml(msg.chat.id, formatFailureCard('Accept Failed', 'accept_contract', result));
            return;
        }

        const nextCommand = nextCommandForAction(result.nextSuggestedAction, result.escrowId ?? escrowId);
        await sendHtml(
            msg.chat.id,
            [
                '🤝 <b>Escrow Accepted</b>',
                DIVIDER,
                `<b>Escrow ID</b>: <code>${escapeHtml(result.escrowId ?? escrowId)}</code>`,
                `<b>Status</b>: ${statusBadge(result.status)}`,
                '',
                `✅ ${escapeHtml(result.summary)}`,
                nextCommand ? `➡️ <b>Next</b>: <code>${escapeHtml(nextCommand)}</code>` : '',
            ].join('\n'),
        );
    });
});

bot.onText(/^\/deliver(?:@[\w_]+)?(?:\s+.*)?$/, (msg) => {
    void handleCommand(msg, async () => {
        const parsed = parseCommand(msg.text);
        if (!parsed || parsed.command !== '/deliver') {
            return;
        }

        if (!(await ensureRoleAccess(msg, 'provider'))) {
            return;
        }

        const [escrowId, deliveryHash, ...deliveryUriParts] = parsed.args;
        if (!escrowId || !deliveryHash || deliveryUriParts.length === 0) {
            await sendHtml(
                msg.chat.id,
                [
                    'ℹ️ <b>Deliver Command</b>',
                    DIVIDER,
                    `<code>${escapeHtml(USAGE.deliver)}</code>`,
                ].join('\n'),
            );
            return;
        }

        const deliveryUri = deliveryUriParts.join(' ');
        await sendHtml(msg.chat.id, '⏳ <b>Submitting delivery proof...</b>');
        const result = await runTool('submit_delivery', {
            escrowId,
            deliveryHash,
            deliveryUri,
        });
        if (!result.success) {
            await sendHtml(msg.chat.id, formatFailureCard('Delivery Failed', 'submit_delivery', result));
            return;
        }

        const nextCommand = nextCommandForAction(result.nextSuggestedAction, result.escrowId ?? escrowId);
        await sendHtml(
            msg.chat.id,
            [
                '📦 <b>Delivery Submitted</b>',
                DIVIDER,
                `<b>Escrow ID</b>: <code>${escapeHtml(result.escrowId ?? escrowId)}</code>`,
                `<b>Status</b>: ${statusBadge(result.status)}`,
                `<b>Proof URI</b>: <code>${escapeHtml(deliveryUriSummary(deliveryUri))}</code>`,
                '',
                `✅ ${escapeHtml(result.summary)}`,
                nextCommand ? `➡️ <b>Next</b>: <code>${escapeHtml(nextCommand)}</code>` : '',
            ].join('\n'),
        );
    });
});

bot.onText(/^\/finalize(?:@[\w_]+)?(?:\s+.*)?$/, (msg) => {
    void handleCommand(msg, async () => {
        const parsed = parseCommand(msg.text);
        if (!parsed || parsed.command !== '/finalize') {
            return;
        }

        if (!(await ensureRoleAccess(msg, 'requester'))) {
            return;
        }

        const [escrowId] = parsed.args;
        if (!escrowId) {
            await sendHtml(
                msg.chat.id,
                [
                    'ℹ️ <b>Finalize Command</b>',
                    DIVIDER,
                    `<code>${escapeHtml(USAGE.finalize)}</code>`,
                ].join('\n'),
            );
            return;
        }

        await sendHtml(msg.chat.id, '⏳ <b>Finalizing payment release...</b>');
        const result = await runTool('finalize_payment', { escrowId });
        if (!result.success) {
            await sendHtml(msg.chat.id, formatFailureCard('Finalize Failed', 'finalize_payment', result));
            return;
        }

        await sendHtml(
            msg.chat.id,
            [
                '💸 <b>Payment Finalized</b>',
                DIVIDER,
                `<b>Escrow ID</b>: <code>${escapeHtml(result.escrowId ?? escrowId)}</code>`,
                `<b>Status</b>: ${statusBadge(result.status)}`,
                '',
                `✅ ${escapeHtml(result.summary)}`,
                'Settlement is completed on-chain.',
            ].join('\n'),
        );
    });
});

bot.on('polling_error', (error) => {
    console.error(`[Polling Error] ${error.message}`);
});

console.log(`Telegram AgentEscrow Bot started (thin shell over MCP). bindings=${accessControl.storagePath}`);

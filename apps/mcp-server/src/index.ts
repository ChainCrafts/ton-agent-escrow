import 'dotenv/config';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { createRuntime } from './runtime';
import { TOOL_DEFINITIONS, executeTool, toMcpToolResult } from './tools';

async function main() {
    const runtime = await createRuntime();

    const server = new Server(
        {
            name: 'agent-escrow-mcp',
            version: '0.1.0',
        },
        {
            capabilities: {
                tools: {},
            },
        },
    );

    server.setRequestHandler(ListToolsRequestSchema, async () => {
        return {
            tools: TOOL_DEFINITIONS,
        };
    });

    server.setRequestHandler(CallToolRequestSchema, async (request) => {
        const toolName = request.params.name;
        const args = request.params.arguments ?? {};
        const result = await executeTool(runtime, toolName, args);
        return toMcpToolResult(result);
    });

    const transport = new StdioServerTransport();
    await server.connect(transport);

    console.error(
        `[agent-escrow-mcp] ready on stdio | network=${runtime.network} | contract=${runtime.contractAddress} | requester=${runtime.requesterAddress} | provider=${runtime.providerAddress}`,
    );
}

main().catch((error) => {
    const message = error instanceof Error ? error.stack ?? error.message : String(error);
    console.error(`[agent-escrow-mcp] startup failed: ${message}`);
    process.exit(1);
});

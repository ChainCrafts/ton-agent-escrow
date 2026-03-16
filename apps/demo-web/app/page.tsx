import { agentEscrowDemoConfig } from '../lib/agentEscrowConfig';

export default function Home() {
    return (
        <main style={{ padding: 24, fontFamily: 'ui-sans-serif, system-ui, sans-serif' }}>
            <h1>AgentEscrow Demo Web (Day 1 Placeholder)</h1>
            <p>UI implementation starts on Day 2 according to docs/backlog.md.</p>
            <p>Network: {agentEscrowDemoConfig.network}</p>
            <p>Contract: {agentEscrowDemoConfig.address}</p>
            <p>
                Explorer:{' '}
                <a href={agentEscrowDemoConfig.tonviewerUrl} target="_blank" rel="noreferrer">
                    {agentEscrowDemoConfig.tonviewerUrl}
                </a>
            </p>
        </main>
    );
}

import { useEffect, useRef } from 'react';
import RenderQueueProcessor from '../components/RenderQueueProcessor';
import { runAgentRenderJob } from './agentRenderJob';

export default function AgentRenderHost() {
    const startedRef = useRef(false);

    useEffect(() => {
        if (startedRef.current) return;
        startedRef.current = true;
        runAgentRenderJob();
    }, []);

    return <RenderQueueProcessor />;
}

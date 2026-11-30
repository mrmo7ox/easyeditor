import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import AgentRenderHost from './agent/AgentRenderHost.jsx'
import { isAgentRenderWindow } from './agent/agentRenderJob.js'
import './index.css'

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    {isAgentRenderWindow() ? <AgentRenderHost /> : <App />}
  </React.StrictMode>,
)

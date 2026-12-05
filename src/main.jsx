import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import Workspace from './Workspace.jsx'
import App from './App.jsx'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <Workspace dashboard={App} />
  </StrictMode>,
)

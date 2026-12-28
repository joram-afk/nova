import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import Privacy from './Privacy'
import Offline from './Offline'
import { applyTheme } from './lib/settings'
import './style.css'
import './polish.css' // last, so its rules win over the older stylesheets
import './background.css'

let saved = 'midnight'
try { saved = localStorage.getItem('nova-theme') || 'midnight' } catch { /* storage blocked */ }
applyTheme(saved)

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {window.location.pathname === '/privacy' ? <Privacy /> : <App />}
    <Offline />
  </React.StrictMode>
)

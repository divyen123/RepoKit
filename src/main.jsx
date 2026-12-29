import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import ErrorBoundary from './components/ErrorBoundary.jsx'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ErrorBoundary name="RepoKit" isWholeApp>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)

// Makes RepoKit installable and lets it open without internet. Starts after the page has loaded, so it slows nothing down.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => {}) })
}

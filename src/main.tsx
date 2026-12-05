import React from 'react'
import ReactDOM from 'react-dom/client'
import { AppProvider } from './lib/appStore'
import App from './App'
import './styles/index.css'

console.log('[Main] Rendering app...')

// Если Electron не смог включить аппаратный композитинг (старый драйвер,
// SwiftShader), помечаем документ — CSS отключит дорогие blur/shadow эффекты.
type GpuStatus = Record<string, string>
const bridge = (window as unknown as { api?: { gpuStatus?: () => Promise<GpuStatus | null> } }).api
if (bridge?.gpuStatus) {
  bridge
    .gpuStatus()
    .then((status) => {
      const compositing = status?.gpu_compositing
      if (compositing && !compositing.startsWith('enabled')) {
        document.documentElement.classList.add('is-software-render')
        console.warn('[GPU] Software compositing detected:', compositing)
      }
    })
    .catch(() => {})
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AppProvider>
      <App />
    </AppProvider>
  </React.StrictMode>
)

console.log('[Main] App rendered')

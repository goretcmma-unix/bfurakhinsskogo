import { useMemo, useState, useEffect, useRef, useCallback } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import Sidebar from './components/layout/Sidebar'
import TopBar from './components/layout/TopBar'
import DashboardPage from './pages/DashboardPage'
import OperationsPage from './pages/OperationsPage'
import ReportsPage from './pages/ReportsPage'
import SettingsPage from './pages/SettingsPage'
import SberTestPage from './pages/SberTestPage'
import { ErrorBoundary } from './components/ui/ErrorBoundary'
import { useApp } from './lib/appStore'
import { initDatabase, setDirectorAuthHeaders } from './lib/supabase'
function cn(...xs: Array<string | false | null | undefined>) { return xs.filter(Boolean).join(' ') }
import type { TxType } from './lib/types'

type AuthPhase = 'scan' | 'denied' | 'verified' | 'pin' | 'ok' | 'error';

function wait(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

function DeviceAuthGate({ onReady }: { onReady: () => void }) {
  const [phase, setPhase] = useState<AuthPhase>('scan');
  const [deviceId, setDeviceId] = useState('');
  const [deviceName, setDeviceName] = useState('ПК директора');
  const [pinDigits, setPinDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        setPhase('scan');
        setError('');
        await wait(700);
        const init = await window.api?.authAutoInit?.();
        if (cancelled) return;
        if (!init || init.status === 'ERROR') {
          setPhase('error');
          setError(init?.error || 'Не удалось выполнить проверку устройства');
          return;
        }
        setDeviceId(init.deviceId || '');
        if (init.status === 'DEVICE_DENIED') {
          setPhase('denied');
          return;
        }
        setDeviceName(init.deviceName || 'ПК директора');
        setPhase('verified');
        await wait(500);
        if (cancelled) return;
        setPhase('pin');
        const pin = String(init.pin || '');
        for (let i = 0; i < 6; i++) {
          if (cancelled) return;
          setPinDigits((prev) => {
            const next = [...prev];
            next[i] = pin[i] ?? '';
            return next;
          });
          await wait(130);
        }
        if (cancelled) return;
        const verify = await window.api?.authAutoVerify?.(pin);
        if (cancelled) return;
        if (!verify?.ok) {
          setPhase('error');
          setError(verify?.error || 'PIN не подтверждён');
          return;
        }
        const headers = await window.api?.authGetHeaders?.();
        if (!headers) {
          setPhase('error');
          setError('Не удалось получить сессию');
          return;
        }
        setDirectorAuthHeaders(headers);
        setPhase('ok');
        await wait(250);
        if (!cancelled) onReady();
      } catch (e: any) {
        if (cancelled) return;
        setPhase('error');
        setError(e?.message || 'Ошибка авторизации устройства');
      }
    })();
    return () => { cancelled = true; };
  }, [onReady]);

  const copyId = async () => {
    if (!deviceId) return;
    try {
      await navigator.clipboard.writeText(deviceId);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore
    }
  };

  return (
    <div className="min-h-screen bg-[#0B0D0D] text-white flex items-center justify-center p-6">
      <div className="w-full max-w-[560px] rounded-2xl border border-white/10 bg-white/[0.03] p-8 shadow-2xl">
        <div className="text-xs uppercase tracking-[0.24em] text-white/40 mb-3">Безопасность</div>
        <h1 className="text-2xl font-semibold mb-2">Проверка устройства</h1>
        <p className="text-sm text-white/55 mb-8">
          Доступ к панели управления разрешён только с авторизованного ПК директора.
        </p>

        {(phase === 'scan') && (
          <div className="flex items-center gap-4">
            <div className="relative h-12 w-12">
              <div className="absolute inset-0 rounded-full border border-emerald-400/30" />
              <div className="absolute inset-0 rounded-full border-t-2 border-emerald-400 animate-spin" />
              <div className="absolute inset-[10px] rounded-full bg-emerald-400/10" />
            </div>
            <div>
              <div className="text-sm font-medium text-emerald-300">Сканирование устройства…</div>
              <div className="text-xs text-white/45 mt-1">Проверяем аппаратный идентификатор</div>
            </div>
          </div>
        )}

        {phase === 'denied' && (
          <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-5">
            <div className="text-red-300 font-semibold text-lg">Доступ ограничен</div>
            <div className="text-sm text-red-200/80 mt-2">
              Это устройство не зарегистрировано как ПК директора.
            </div>
            <div className="mt-4">
              <div className="text-xs text-white/45 mb-2">ID устройства (SHA-256 MachineGuid)</div>
              <div className="flex gap-2">
                <code className="flex-1 text-xs break-all rounded-lg bg-black/30 border border-white/10 px-3 py-2 text-white/80">
                  {deviceId || '—'}
                </code>
                <button
                  onClick={copyId}
                  className="px-3 py-2 rounded-lg bg-white/10 hover:bg-white/15 text-xs text-white border border-white/10"
                >
                  {copied ? 'Скопировано' : 'Скопировать ID'}
                </button>
              </div>
            </div>
          </div>
        )}

        {(phase === 'verified' || phase === 'pin' || phase === 'ok') && (
          <div className="space-y-5">
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4">
              <div className="text-emerald-300 font-medium">Устройство подтверждено</div>
              <div className="text-xs text-emerald-200/70 mt-1">{deviceName}</div>
            </div>
            <div>
              <div className="text-xs text-white/45 mb-3">Проверка PIN-кода</div>
              <div className="flex gap-2">
                {pinDigits.map((d, i) => (
                  <div
                    key={i}
                    className={cn(
                      'h-12 w-11 rounded-lg border flex items-center justify-center text-lg font-semibold tabular-nums transition-all',
                      d ? 'border-emerald-400/50 bg-emerald-400/10 text-emerald-200' : 'border-white/10 bg-black/20 text-white/20'
                    )}
                  >
                    {d || '•'}
                  </div>
                ))}
              </div>
              <div className="text-xs text-white/40 mt-3">
                {phase === 'ok' ? 'Доступ разрешён. Открываем панель…' : 'PIN вводится автоматически'}
              </div>
            </div>
          </div>
        )}

        {phase === 'error' && (
          <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-5">
            <div className="text-red-300 font-semibold">Ошибка проверки</div>
            <div className="text-sm text-red-200/80 mt-2">{error}</div>
          </div>
        )}
      </div>
    </div>
  );
}

export default function App() {
  const { t } = useApp()
  const [authReady, setAuthReady] = useState(false)
  const [active, setActive] = useState('about')
  const [collapsed, setCollapsed] = useState(false)
  const [initialTxType, setInitialTxType] = useState<TxType | null>(null)
  const mainRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!authReady) return
    initDatabase()
  }, [authReady])

  const scrollToTop = useCallback(() => {
    mainRef.current?.scrollTo({ top: 0, behavior: 'auto' })
  }, [])

  const title = useMemo(() => {
    const map: Record<string, string> = {
      about: 'О фонде',
      finance: 'Финансы',
      reports: 'Отчетность',
      impact: 'Влияние',
      'sber-test': 'Сбер API Тест'
    }
    return map[active] ?? 'О фонде'
  }, [active])

  const [visited, setVisited] = useState<Set<string>>(() => new Set(['about']))
  useEffect(() => {
    setVisited((prev) => (prev.has(active) ? prev : new Set(prev).add(active)))
  }, [active])

  useEffect(() => {
    scrollToTop()
  }, [active, scrollToTop])

  // Предзагрузка соседних вкладок в фоне, чтобы первый переход был без паузы.
  useEffect(() => {
    if (!authReady) return
    const warm = () => setVisited((prev) => {
      const next = new Set(prev)
      ;['about', 'finance', 'reports', 'impact'].forEach((k) => next.add(k))
      return next
    })
    const ric = (window as any).requestIdleCallback
    if (typeof ric === 'function') {
      const id = ric(warm, { timeout: 1200 })
      return () => (window as any).cancelIdleCallback?.(id)
    }
    const t = window.setTimeout(warm, 400)
    return () => window.clearTimeout(t)
  }, [authReady])

  if (!authReady) {
    return <DeviceAuthGate onReady={() => setAuthReady(true)} />
  }

  const pages: Array<{ id: string; node: JSX.Element }> = [
    { id: 'about', node: <DashboardPage onNavigate={setActive} setInitialTxType={setInitialTxType} /> },
    { id: 'finance', node: <OperationsPage initialTxType={initialTxType} setInitialTxType={setInitialTxType} /> },
    { id: 'reports', node: <ReportsPage /> },
    { id: 'impact', node: <SettingsPage /> },
    { id: 'sber-test', node: <SberTestPage /> },
  ]

  return (
    <div className="h-screen w-screen overflow-hidden text-text">
      <div className="flex h-full">
        <Sidebar active={active} collapsed={collapsed} onSelect={setActive} onToggle={() => setCollapsed((v) => !v)} />
        <div className="flex min-w-0 flex-1 flex-col">
          <TopBar title={title} />
          <main ref={mainRef} className="min-h-0 flex-1 overflow-auto p-5">
            <ErrorBoundary>
              {pages.map(({ id, node }) => visited.has(id) ? (
                <div key={id} style={{ display: active === id ? 'block' : 'none' }} className="flex-1 min-h-0">
                  {active === id ? (
                    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.1 }} className="flex-1 min-h-0">
                      {node}
                    </motion.div>
                  ) : node}
                </div>
              ) : null)}
            </ErrorBoundary>
          </main>
        </div>
      </div>
    </div>
  )
}

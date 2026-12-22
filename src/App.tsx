import { useCallback, useEffect, useRef, useState } from 'react';
import {
  acceptLoginSession,
  canDisplayPatientData,
  clearAccessSchedule,
  configureSessionHooks,
  clearResourceCache,
  getLinkedCards,
  getProfile,
  setCachePatient,
  isDisplayExpired,
  loadRuntimeConfig,
  logoutAfterFlag,
  logoutClearingFlag,
  quietBootstrap,
  refreshSession,
  resetSharedRefresh,
  revalidateDisplay,
} from './api/client';
import type { PatientCandidate, TokenPair } from './api/types';
import { AppointmentsScreen } from './screens/AppointmentsScreen';
import { CalendarScreen } from './screens/CalendarScreen';
import { HistoryScreen } from './screens/HistoryScreen';
import { LoginScreen } from './screens/LoginScreen';
import { ProfileScreen } from './screens/ProfileScreen';
import { SelectProfileScreen } from './screens/SelectProfileScreen';
import { shouldWatchIdle, startIdleWatch } from './session/idle';
import {
  advanceSession,
  getGeneration,
  getServerSession,
  hasLoginPendingFlag,
  hasLogoutFlag,
  holdCabinetLock,
  isCurrentGeneration,
  isSecurePageContext,
  isSessionChangedError,
  locksSupported,
  setLogoutFlag,
  setServerSession,
  trackLogoutNetwork,
} from './session/sessionGate';
import { clearAccessToken } from './session/tokenStore';
import { PROFILE_CHIP_CLEARED, resolveProfileChip } from './ui/profileChip';

type Tab = 'appointments' | 'history' | 'labs' | 'studies' | 'calendar' | 'profile';

const CABINET_TABS: Array<[Tab, string]> = [
  ['appointments', 'Мои записи'],
  ['history', 'История'],
  ['labs', 'Анализы'],
  ['studies', 'Обследования'],
  ['calendar', 'Календарь'],
  ['profile', 'Профиль'],
];
type Phase =
  | { kind: 'boot' }
  | { kind: 'insecure' }
  | { kind: 'unsupported' }
  | { kind: 'waiting' }
  | { kind: 'checking' }
  | { kind: 'login' }
  | { kind: 'select'; selectToken: string; candidates: PatientCandidate[] }
  | { kind: 'switch'; candidates: PatientCandidate[] }
  | { kind: 'cabinet'; tab: Tab };

export function App() {
  const [phase, setPhase] = useState<Phase>({ kind: 'boot' });
  const [ownsLock, setOwnsLock] = useState(false);
  const [clinicPhone, setClinicPhone] = useState('');
  const [seasonalNy, setSeasonalNy] = useState(false);
  const [profileChip, setProfileChip] = useState('');
  const [profileKey, setProfileKey] = useState('');
  const [canSwitchCard, setCanSwitchCard] = useState(false);
  const lockRelease = useRef<(() => void) | null>(null);
  const cabinetTab = useRef<Tab>('appointments');
  const [mountedTabs, setMountedTabs] = useState<Partial<Record<Tab, boolean>>>({ appointments: true });

  const showLogin = useCallback(() => {
    setPhase({ kind: 'login' });
  }, []);

  const endLocalSession = useCallback(() => {
    advanceSession();
    resetSharedRefresh();
    clearAccessToken();
    setServerSession(null);
    clearAccessSchedule();
    setProfileChip(PROFILE_CHIP_CLEARED);
    setProfileKey('');
    setCanSwitchCard(false);
    clearResourceCache();
    setMountedTabs({ appointments: true });
    showLogin();
  }, [showLogin]);

  const loadProfileChip = useCallback(() => {
    const gen = getGeneration();
    void Promise.allSettled([getProfile(), getLinkedCards()]).then(([profileResult, cardsResult]) => {
      if (profileResult.status === 'fulfilled') {
        const p = profileResult.value;
        const next = resolveProfileChip(gen, isCurrentGeneration, {
          ok: true,
          select_label: p.select_label,
        });
        if (next !== null) setProfileChip(next);
        if (isCurrentGeneration(gen)) {
          setCachePatient(String(p.patient_id));
          setProfileKey(String(p.patient_id));
        }
      } else {
        const next = resolveProfileChip(gen, isCurrentGeneration, { ok: false });
        if (next !== null) setProfileChip(next);
      }
      if (!isCurrentGeneration(gen)) return;
      if (cardsResult.status === 'fulfilled') setCanSwitchCard(cardsResult.value.length > 1);
      else setCanSwitchCard(false);
    });
  }, []);

  const doLogout = useCallback(async () => {
    const session = getServerSession();
    setLogoutFlag();
    endLocalSession();
    await trackLogoutNetwork(() => logoutClearingFlag(session).then(() => undefined));
  }, [endLocalSession]);

  const enterCabinet = useCallback((tokens: TokenPair) => {
    advanceSession();
    resetSharedRefresh();
    try {
      acceptLoginSession(tokens);
    } catch {
      // Incomplete payload: do not clear pending/logout flags (reload must not restore).
      showLogin();
      return;
    }
    cabinetTab.current = 'appointments';
    setPhase({ kind: 'cabinet', tab: 'appointments' });
    loadProfileChip();
  }, [showLogin, loadProfileChip]);

  const releaseLock = useCallback(() => {
    lockRelease.current?.();
    lockRelease.current = null;
    setOwnsLock(false);
  }, []);

  const showCabinet = useCallback((tab?: Tab) => {
    const t = tab ?? cabinetTab.current;
    cabinetTab.current = t;
    setPhase({ kind: 'cabinet', tab: t });
    loadProfileChip();
  }, [loadProfileChip]);

  /** Ю1: hide data immediately, then one refresh; Ю2: ignore if generation changed. */
  const runDisplayRevalidate = useCallback(() => {
    void revalidateDisplay({
      onChecking: () => setPhase({ kind: 'checking' }),
      onOk: () => showCabinet(),
      onFail: () => endLocalSession(),
    });
  }, [endLocalSession, showCabinet]);

  const bootCabinet = useCallback(async () => {
    const bootGen = getGeneration();
    const cfg = await loadRuntimeConfig();
    if (!isCurrentGeneration(bootGen)) return;
    setClinicPhone(cfg.clinic_phone || '');
    setSeasonalNy(Boolean(cfg.seasonal_ny));

    if (hasLogoutFlag() || hasLoginPendingFlag()) {
      await logoutAfterFlag();
      if (!isCurrentGeneration(bootGen)) return;
      setPhase({ kind: 'login' });
      return;
    }

    const ok = await quietBootstrap();
    if (!isCurrentGeneration(bootGen)) return;
    if (ok) showCabinet('appointments');
    else setPhase({ kind: 'login' });
  }, [showCabinet]);

  useEffect(() => {
    configureSessionHooks({
      refresh: async () => {
        try {
          await refreshSession();
          return true;
        } catch (e) {
          if (isSessionChangedError(e)) return false;
          return false;
        }
      },
      onSessionLost: () => {
        void doLogout();
      },
      onSessionChanged: () => {
        endLocalSession();
      },
      onDisplayExpired: () => {
        runDisplayRevalidate();
      },
      onPreemptRefresh: () => {
        const gen = getGeneration();
        void (async () => {
          try {
            await refreshSession();
            if (!isCurrentGeneration(gen)) return;
          } catch {
            // Preempt failure: keep showing data until displayUntil; that path revalidates.
            if (!isCurrentGeneration(gen)) return;
          }
        })();
      },
    });
  }, [doLogout, endLocalSession, runDisplayRevalidate]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      // Insecure context first: no lock, no API.
      if (!isSecurePageContext()) {
        if (!cancelled) setPhase({ kind: 'insecure' });
        return;
      }
      if (!locksSupported()) {
        if (!cancelled) setPhase({ kind: 'unsupported' });
        return;
      }
      const handle = await holdCabinetLock(() => {
        if (!cancelled) setPhase({ kind: 'waiting' });
      });
      if (cancelled) {
        handle.release();
        return;
      }
      lockRelease.current = handle.release;
      setOwnsLock(true);
      setPhase({ kind: 'boot' });
      await bootCabinet();
    })();
    return () => {
      cancelled = true;
      releaseLock();
    };
  }, [bootCabinet, releaseLock]);

  useEffect(() => {
    if (phase.kind !== 'cabinet') return;
    setMountedTabs((prev) => (prev[phase.tab] ? prev : { ...prev, [phase.tab]: true }));
  }, [phase]);

  const idleActive = ownsLock && shouldWatchIdle(phase.kind);
  useEffect(() => {
    if (!idleActive) return;
    return startIdleWatch(() => {
      void doLogout();
    });
  }, [idleActive, doLogout]);

  useEffect(() => {
    if (!ownsLock) return;
    const onResume = () => {
      if (document.visibilityState === 'hidden') return;
      if (phase.kind !== 'cabinet' && phase.kind !== 'checking') return;
      if (!isDisplayExpired()) return;
      runDisplayRevalidate();
    };
    document.addEventListener('visibilitychange', onResume);
    window.addEventListener('focus', onResume);
    window.addEventListener('pageshow', onResume);
    return () => {
      document.removeEventListener('visibilitychange', onResume);
      window.removeEventListener('focus', onResume);
      window.removeEventListener('pageshow', onResume);
    };
  }, [ownsLock, phase.kind, runDisplayRevalidate]);

  // Login / cabinet / select only while this tab owns the lock.
  if (!ownsLock) {
    if (phase.kind === 'insecure') {
      return (
        <div className="app-shell">
          <header className="topbar">
            <div className="brand">МедКвадрат</div>
          </header>
          <section className="panel stack">
            <h1 className="heading-flush">Нужен защищённый адрес</h1>
            <p className="muted">
              Личный кабинет открывается только по защищённому адресу (https). Обратитесь в клинику.
            </p>
          </section>
        </div>
      );
    }
    if (phase.kind === 'unsupported') {
      return (
        <div className="app-shell">
          <header className="topbar">
            <div className="brand">МедКвадрат</div>
          </header>
          <section className="panel stack">
            <h1 className="heading-flush">Обновите браузер</h1>
            <p className="muted">
              Для входа в личный кабинет нужен современный браузер с поддержкой блокировок вкладок.
            </p>
          </section>
        </div>
      );
    }
    if (phase.kind === 'waiting') {
      return (
        <div className="app-shell">
          <header className="topbar">
            <div className="brand">МедКвадрат</div>
          </header>
          <section className="panel stack">
            <h1 className="heading-flush">Личный кабинет открыт в другой вкладке</h1>
            <p className="muted">Закройте её — кабинет откроется здесь</p>
          </section>
        </div>
      );
    }
    return (
      <div className="app-shell">
        <header className="topbar">
          <div className="brand">МедКвадрат</div>
        </header>
        <p className="muted">Открываем кабинет…</p>
      </div>
    );
  }

  const showPatientData = phase.kind === 'cabinet' && canDisplayPatientData();

  return (
    <div className={`app-shell${seasonalNy ? ' seasonal-ny' : ''}`}>
      <div className="cabinet-chrome">
      <header className="topbar">
        <div className="brand-row">
          <div className="brand">МедКвадрат{seasonalNy ? <span className="seasonal-mark" aria-hidden="true"> ❄</span> : null}</div>
          {showPatientData && profileChip ? (
            <span className="profile-chip" title="Активный профиль">
              {profileChip}
            </span>
          ) : null}
        </div>
        {showPatientData ? (
          <div className="topbar-actions">
            {canSwitchCard ? (
              <button
                type="button"
                className="btn ghost"
                onClick={() => {
                  clearResourceCache();
                  void getLinkedCards()
                    .then((cards) => {
                      if (cards.length > 1) setPhase({ kind: 'switch', candidates: cards });
                    })
                    .catch(() => undefined);
                }}
              >
                Сменить карту
              </button>
            ) : null}
            <button type="button" className="btn ghost" onClick={() => void doLogout()}>
              Выйти
            </button>
          </div>
        ) : null}
      </header>

      {showPatientData ? (
        <nav className="nav" aria-label="Разделы">
          {CABINET_TABS.map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={phase.kind === 'cabinet' && phase.tab === id ? 'active' : ''}
              onClick={() => {
                cabinetTab.current = id;
                setMountedTabs((prev) => ({ ...prev, [id]: true }));
                setPhase({ kind: 'cabinet', tab: id });
              }}
            >
              {label}
            </button>
          ))}
        </nav>
      ) : null}
      </div>

      {phase.kind === 'boot' ? <p className="muted">Открываем кабинет…</p> : null}
      {phase.kind === 'checking' ? (
        <section className="panel stack">
          <h1 className="heading-flush">Проверяем сессию…</h1>
          <p className="muted">Подождите, обновляем доступ к кабинету.</p>
        </section>
      ) : null}

      {phase.kind === 'login' ? (
        <LoginScreen
          seasonalNy={seasonalNy}
          clinicPhone={clinicPhone}
          onTokens={(tokens) => enterCabinet(tokens)}
          onCandidates={(selectToken, candidates) =>
            setPhase({ kind: 'select', selectToken, candidates })
          }
        />
      ) : null}

      {phase.kind === 'select' ? (
        <SelectProfileScreen
          selectToken={phase.selectToken}
          candidates={phase.candidates}
          onTokens={(tokens) => enterCabinet(tokens)}
          onBack={showLogin}
        />
      ) : null}

      {phase.kind === 'switch' ? (
        <SelectProfileScreen
          sessionSwitch
          candidates={phase.candidates}
          onTokens={(tokens) => enterCabinet(tokens)}
          onBack={() => showCabinet()}
        />
      ) : null}

      {showPatientData && mountedTabs.appointments ? (
        <div hidden={phase.tab !== 'appointments'}>
          <AppointmentsScreen clinicPhone={clinicPhone} seasonalNy={seasonalNy} />
        </div>
      ) : null}
      {showPatientData && mountedTabs.history ? (
        <div hidden={phase.tab !== 'history'}>
          <HistoryScreen key={`history-${profileKey}`} section="visits" profileKey={profileKey} />
        </div>
      ) : null}
      {showPatientData && mountedTabs.labs ? (
        <div hidden={phase.tab !== 'labs'}>
          <HistoryScreen key={`labs-${profileKey}`} section="labs" profileKey={profileKey} />
        </div>
      ) : null}
      {showPatientData && mountedTabs.studies ? (
        <div hidden={phase.tab !== 'studies'}>
          <HistoryScreen key={`studies-${profileKey}`} section="studies" profileKey={profileKey} />
        </div>
      ) : null}
      {showPatientData && mountedTabs.calendar ? (
        <div hidden={phase.tab !== 'calendar'}>
          <CalendarScreen key={`cal-${profileKey}`} profileKey={profileKey} seasonal={seasonalNy} />
        </div>
      ) : null}
      {showPatientData && mountedTabs.profile ? (
        <div hidden={phase.tab !== 'profile'}>
          <ProfileScreen seasonalNy={seasonalNy} clinicPhone={clinicPhone} />
        </div>
      ) : null}
    </div>
  );
}

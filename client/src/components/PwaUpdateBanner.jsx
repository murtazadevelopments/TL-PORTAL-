import { useEffect, useState } from 'react';

/**
 * Shown when vite-plugin-pwa (registerType: prompt) detects a waiting worker.
 */
export default function PwaUpdateBanner() {
  const [registration, setRegistration] = useState(null);

  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return undefined;

    let cancelled = false;

    function onNeedRefresh(reg) {
      if (!cancelled) setRegistration(reg || null);
    }

    // vite-plugin-pwa virtual module (prompt mode)
    import('virtual:pwa-register')
      .then(({ registerSW }) => {
        if (cancelled) return;
        const updateSW = registerSW({
          immediate: true,
          onNeedRefresh() {
            onNeedRefresh({ updateSW });
          },
          onRegisteredSW(_url, reg) {
            // Check on focus / interval
            const check = () => reg?.update?.().catch(() => {});
            check();
            const id = setInterval(check, 60 * 1000);
            const onFocus = () => {
              if (document.visibilityState === 'visible') check();
            };
            document.addEventListener('visibilitychange', onFocus);
            window.addEventListener('focus', onFocus);
            reg.__tlCleanup = () => {
              clearInterval(id);
              document.removeEventListener('visibilitychange', onFocus);
              window.removeEventListener('focus', onFocus);
            };
          },
        });
      })
      .catch(() => {
        /* plugin disabled in some builds */
      });

    return () => {
      cancelled = true;
    };
  }, []);

  if (!registration) return null;

  return (
    <div
      role="status"
      style={{
        position: 'fixed',
        left: '50%',
        bottom: '1.25rem',
        transform: 'translateX(-50%)',
        zIndex: 10000,
        background: '#111827',
        color: '#f9fafb',
        padding: '0.75rem 1rem',
        borderRadius: '10px',
        boxShadow: '0 8px 24px rgba(0,0,0,0.35)',
        display: 'flex',
        gap: '0.75rem',
        alignItems: 'center',
        maxWidth: 'min(92vw, 28rem)',
      }}
    >
      <span style={{ flex: 1 }}>New version available — Refresh</span>
      <button
        type="button"
        className="btn btn-primary"
        style={{ whiteSpace: 'nowrap' }}
        onClick={() => {
          const updateSW = registration.updateSW;
          if (typeof updateSW === 'function') {
            updateSW(true);
          } else {
            window.location.reload();
          }
        }}
      >
        Refresh
      </button>
    </div>
  );
}

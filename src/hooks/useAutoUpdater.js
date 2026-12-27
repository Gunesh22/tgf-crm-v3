import React, { useEffect, useRef } from 'react';
import toast from 'react-hot-toast';

export function useAutoUpdater() {
  const checkedRef = useRef(false);

  useEffect(() => {
    if (checkedRef.current) return;
    checkedRef.current = true;

    const checkVersion = async () => {
      try {
        const res = await fetch('/api/version', { cache: 'no-store' });
        if (!res.ok) return;

        const text = await res.text();
        const trimmed = text.trim();
        if (!trimmed.startsWith('{')) return;

        let data = null;
        try {
          data = JSON.parse(trimmed);
        } catch {
          return;
        }

        const serverVersion = data?.version;
        if (!serverVersion || serverVersion === 'dev_build') return;

        const seenKey = 'tgf_crm_app_version_v1';
        const prevVersion = localStorage.getItem(seenKey);
        if (!prevVersion) {
          localStorage.setItem(seenKey, serverVersion);
          return;
        }

        if (prevVersion !== serverVersion) {
          toast(
            (t) =>
              React.createElement(
                'div',
                { className: 'flex items-center gap-3 text-xs' },
                React.createElement(
                  'span',
                  { className: 'font-semibold text-slate-900' },
                  'New CRM update available'
                ),
                React.createElement(
                  'button',
                  {
                    type: 'button',
                    onClick: () => {
                      localStorage.setItem(seenKey, serverVersion);
                      toast.dismiss(t.id);
                      window.location.reload();
                    },
                    className: 'px-2.5 py-1 rounded-md bg-emerald-700 text-white font-semibold cursor-pointer',
                  },
                  'Refresh'
                ),
                React.createElement(
                  'button',
                  {
                    type: 'button',
                    onClick: () => {
                      localStorage.setItem(seenKey, serverVersion);
                      toast.dismiss(t.id);
                    },
                    className: 'text-slate-400 hover:text-slate-700 font-bold cursor-pointer',
                    'aria-label': 'Dismiss',
                  },
                  '✕'
                )
              ),
            { id: 'crm-update-banner', duration: Infinity }
          );
        }
      } catch {}
    };

    void checkVersion();
  }, []);
}

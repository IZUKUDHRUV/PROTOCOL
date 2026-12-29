import React, { useCallback, useEffect, useState } from 'react';
import { History, RotateCcw } from 'lucide-react';
import { api } from '../api/client';

type Activity = Awaited<ReturnType<typeof api.getActivityHistory>>['activity'];

/** Recent catalog changes, with a restore button where a product version was saved. */
export const ActivityHistoryCard: React.FC<{ onToast: (msg: string) => void }> = ({ onToast }) => {
  const [activity, setActivity] = useState<Activity | null>(null);

  const load = useCallback(async () => {
    try {
      setActivity((await api.getActivityHistory()).activity || []);
    } catch (err) {
      setActivity([]);
      onToast(err instanceof Error ? err.message : 'Unable to load activity history.');
    }
  }, [onToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleRestore = async (id: string) => {
    try {
      await api.restoreActivitySnapshot(id);
      onToast('Restored product version from activity history.');
      void load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Snapshot restore failed.');
    }
  };

  return (
    <div className="rounded-xl border border-line bg-surface p-5 shadow-soft space-y-3">
      <h2 className="font-serif text-2xl text-espresso flex items-center gap-2 font-medium tracking-tight">
        <History className="h-4 w-4 text-terracotta-deep" /> Catalog Activity History
      </h2>
      {!activity ? (
        <p className="text-xs text-muted">Loading activity…</p>
      ) : activity.length === 0 ? (
        <p className="text-xs text-muted">No modification history recorded yet.</p>
      ) : (
        <div className="space-y-2 max-h-64 overflow-y-auto">
          {activity.map((act) => (
            <div
              key={act.id}
              className="flex items-center rounded-xl justify-between gap-3 border border-line bg-canvas px-3 py-2 text-xs"
            >
              <div>
                <p className="font-medium text-espresso">{act.summary}</p>
                <p className="text-[10px] text-muted">
                  {act.action} • {new Date(act.timestamp).toLocaleString()}
                </p>
              </div>
              {Boolean(act.snapshot) && (
                <button
                  type="button"
                  onClick={() => handleRestore(act.id)}
                  className="rounded-full inline-flex items-center gap-1 border border-line px-2.5 py-1 text-xs font-medium text-espresso hover:border-line-strong"
                >
                  <RotateCcw className="h-3 w-3" /> Restore
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

import { useState } from 'react';
import { GitMerge } from 'lucide-react';
import { store, useStoreTick } from '@/data/store';
import { formatDateTime } from '@/lib/dates';
import { Button } from '@/components/ui/primitives';
import { Dialog } from '@/components/ui/overlay';

/** Shows sync conflicts and lets the owner choose which version wins. Nothing is overwritten silently. */
export function ConflictCenter() {
  useStoreTick();
  const conflicts = [...store.conflicts.values()];
  const [dismissedAt, setDismissedAt] = useState(0);
  const newest = Math.max(0, ...conflicts.map((c) => c.detectedAt));
  const open = conflicts.length > 0 && newest > dismissedAt;
  const fmt = (v: unknown) => JSON.stringify(v, null, 2) ?? 'Deleted';
  return (
    <Dialog
      open={open}
      onClose={() => setDismissedAt(Date.now())}
      size="lg"
      title={`${conflicts.length} sync ${conflicts.length === 1 ? 'conflict' : 'conflicts'}`}
      description="The same record was changed on two devices. Choose which version to keep for each one."
    >
      <div className="flex flex-col gap-4">
        {conflicts.map((c) => (
          <div key={c.id} className="rounded-lg border border-line">
            <div className="flex items-center gap-2 border-b border-line px-3 py-2 text-[12.5px]">
              <GitMerge size={14} className="text-warn" />
              <span className="font-medium">{c.collection}</span>
              <span className="text-faint">· server version changed {formatDateTime(c.server.updatedAt)}</span>
            </div>
            <div className="grid gap-px bg-line sm:grid-cols-2">
              <div className="bg-overlay p-3">
                <div className="eyebrow mb-1.5">This device</div>
                <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words font-mono text-[11px] text-muted">{c.local ? fmt(c.local) : 'Deleted on this device'}</pre>
                <Button size="sm" variant="secondary" className="mt-2" onClick={() => store.resolveConflict(c.id, 'mine')}>
                  Keep this device's version
                </Button>
              </div>
              <div className="bg-overlay p-3">
                <div className="eyebrow mb-1.5">Other device</div>
                <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words font-mono text-[11px] text-muted">{c.server.deleted ? 'Deleted on the other device' : fmt(c.server.data)}</pre>
                <Button size="sm" variant="secondary" className="mt-2" onClick={() => store.resolveConflict(c.id, 'server')}>
                  Keep other version
                </Button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </Dialog>
  );
}

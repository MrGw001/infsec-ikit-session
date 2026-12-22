import { Check, CircleDashed, Clock } from 'lucide-react';
import { STATUS_META, type SubjectStatus } from '../types';

interface StatusLabelProps {
  status: SubjectStatus;
  compact?: boolean;
}

export function StatusLabel({ status, compact = false }: StatusLabelProps) {
  const meta = STATUS_META[status];

  return (
    <span
      className={`inline-flex items-center gap-1.5 font-mono text-xs whitespace-nowrap shrink-0 ${meta.textClass}`}
    >
      {status === 'ready' && <Check className="w-3 h-3 shrink-0" aria-hidden="true" />}
      {status === 'in-progress' && <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />}
      {status === 'planned' && <CircleDashed className="w-3 h-3 shrink-0" aria-hidden="true" />}
      <span>{compact ? meta.shortLabel : meta.label}</span>
    </span>
  );
}

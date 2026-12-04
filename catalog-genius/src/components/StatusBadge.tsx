import React from 'react';
import { AlertTriangle, CheckCircle2, ShieldAlert, ShieldCheck } from 'lucide-react';
import { AuthenticityStatus, SignalSeverity } from '../types/catalog';

interface StatusBadgeProps {
  status: AuthenticityStatus;
  size?: 'sm' | 'md' | 'lg';
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({ status, size = 'md' }) => {
  const styles: Record<
    AuthenticityStatus,
    { bg: string; border: string; text: string; Icon: React.ComponentType<{ className?: string }> }
  > = {
    'No obvious concerns': {
      bg: 'bg-emerald-50',
      border: 'border-emerald-200',
      text: 'text-emerald-800',
      Icon: ShieldCheck,
    },
    'Needs review': {
      bg: 'bg-amber-50',
      border: 'border-amber-200',
      text: 'text-amber-900',
      Icon: AlertTriangle,
    },
    'High risk': {
      bg: 'bg-rose-50',
      border: 'border-rose-200',
      text: 'text-rose-900',
      Icon: ShieldAlert,
    },
  };

  const sizeClasses = {
    sm: 'px-2 py-0.5 text-xs gap-1',
    md: 'px-2.5 py-1 text-xs font-semibold gap-1.5',
    lg: 'px-3.5 py-1.5 text-sm font-semibold gap-2',
  }[size];

  const iconSize = size === 'lg' ? 'w-4 h-4' : 'w-3.5 h-3.5';
  const current = styles[status];
  const Icon = current.Icon;

  return (
    <span
      className={`inline-flex items-center rounded-full border font-medium whitespace-nowrap ${current.bg} ${current.border} ${current.text} ${sizeClasses}`}
    >
      <Icon className={`${iconSize} shrink-0`} aria-hidden="true" />
      <span>{status}</span>
    </span>
  );
};

interface SeverityPillProps {
  severity: SignalSeverity;
}

export const SeverityPill: React.FC<SeverityPillProps> = ({ severity }) => {
  if (severity === 'pass') {
    return (
      <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 border border-emerald-200">
        <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
        Pass
      </span>
    );
  }
  if (severity === 'watch') {
    return (
      <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-900 border border-amber-200">
        <AlertTriangle className="w-3 h-3" aria-hidden="true" />
        Watch
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-md bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-900 border border-rose-200">
      <ShieldAlert className="w-3 h-3" aria-hidden="true" />
      Flag
    </span>
  );
};

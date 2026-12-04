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
      bg: 'bg-[#EFF6F2]',
      border: 'border-[#C2DDD0]',
      text: 'text-[#1B4332]',
      Icon: ShieldCheck,
    },
    'Needs review': {
      bg: 'bg-[#FEF7EC]',
      border: 'border-[#F3D3A3]',
      text: 'text-[#92400E]',
      Icon: AlertTriangle,
    },
    'High risk': {
      bg: 'bg-[#FDF2F2]',
      border: 'border-[#F3C5C5]',
      text: 'text-[#991B1B]',
      Icon: ShieldAlert,
    },
  };

  const sizeClasses = {
    sm: 'px-2 py-0.5 text-[11px] gap-1',
    md: 'px-2.5 py-1 text-xs font-medium gap-1.5',
    lg: 'px-3 py-1.5 text-sm font-medium gap-2',
  }[size];

  const iconSize = size === 'lg' ? 'w-4 h-4' : 'w-3.5 h-3.5';
  const current = styles[status];
  const Icon = current.Icon;

  return (
    <span
      className={`inline-flex items-center rounded-md border font-medium whitespace-nowrap ${current.bg} ${current.border} ${current.text} ${sizeClasses}`}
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
      <span className="inline-flex items-center gap-1 rounded border border-[#C2DDD0] bg-[#EFF6F2] px-2 py-0.5 text-[11px] font-medium text-[#1B4332]">
        <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
        Pass
      </span>
    );
  }
  if (severity === 'watch') {
    return (
      <span className="inline-flex items-center gap-1 rounded border border-[#F3D3A3] bg-[#FEF7EC] px-2 py-0.5 text-[11px] font-medium text-[#92400E]">
        <AlertTriangle className="w-3 h-3" aria-hidden="true" />
        Watch
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded border border-[#F3C5C5] bg-[#FDF2F2] px-2 py-0.5 text-[11px] font-medium text-[#991B1B]">
      <ShieldAlert className="w-3 h-3" aria-hidden="true" />
      Flag
    </span>
  );
};

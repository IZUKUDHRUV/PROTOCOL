import React from 'react';
import { AlertTriangle, CheckCircle2, ShieldAlert, ShieldCheck } from 'lucide-react';
import { AuthenticityStatus, SignalSeverity } from '../types/catalog';

type BadgeIcon = React.ComponentType<{ className?: string }>;

const GOOD = 'border-success-line bg-success-tint text-success';
const WATCH = 'border-gold bg-gold-tint text-gold-ink';
const BAD = 'border-danger-line bg-danger-tint text-danger';

const STATUS_META: Record<AuthenticityStatus, { style: string; Icon: BadgeIcon }> = {
  'No obvious concerns': { style: GOOD, Icon: ShieldCheck },
  'Needs review': { style: WATCH, Icon: AlertTriangle },
  'High risk': { style: BAD, Icon: ShieldAlert },
};

interface StatusBadgeProps {
  status: AuthenticityStatus;
  size?: 'sm' | 'md' | 'lg';
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({ status, size = 'md' }) => {
  const sizing = {
    sm: 'gap-1 px-2 py-0.5 text-[11px]',
    md: 'gap-1.5 px-2.5 py-1 text-[11px]',
    lg: 'gap-2 px-3 py-1.5 text-xs',
  }[size];
  const { style, Icon } = STATUS_META[status];
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-full border font-medium ${style} ${sizing}`}
    >
      <Icon className={`${size === 'lg' ? 'h-4 w-4' : 'h-3.5 w-3.5'} shrink-0`} aria-hidden="true" />
      <span>{status}</span>
    </span>
  );
};

const SEVERITY_META: Record<SignalSeverity, { label: string; style: string; Icon: BadgeIcon }> = {
  pass: { label: 'Pass', style: GOOD, Icon: CheckCircle2 },
  watch: { label: 'Watch', style: WATCH, Icon: AlertTriangle },
  flag: { label: 'Flag', style: BAD, Icon: ShieldAlert },
};

export const SeverityPill: React.FC<{ severity: SignalSeverity }> = ({ severity }) => {
  const { label, style, Icon } = SEVERITY_META[severity];
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${style}`}
    >
      <Icon className="h-3 w-3" aria-hidden="true" />
      {label}
    </span>
  );
};

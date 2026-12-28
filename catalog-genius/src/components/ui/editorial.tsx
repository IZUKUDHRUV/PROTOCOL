import React from 'react';
import { ChevronDown } from 'lucide-react';

/** Shared Warm Editorial controls. Colours come from the tokens in src/index.css. */

type ButtonVariant = 'primary' | 'outline' | 'ghost';

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary: 'border-terracotta bg-terracotta text-white hover:border-terracotta-hover hover:bg-terracotta-hover',
  outline: 'border-line bg-transparent text-espresso hover:border-line-strong hover:bg-sandstone/60',
  ghost: 'border-transparent bg-transparent text-muted hover:text-espresso',
};

interface PillButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: 'sm' | 'md' | 'lg';
}

export const PillButton: React.FC<PillButtonProps> = ({
  variant = 'outline',
  size = 'sm',
  className = '',
  type = 'button',
  ...rest
}) => {
  const sizing = {
    sm: 'min-h-[34px] px-3.5 text-xs',
    md: 'min-h-[40px] px-4 text-xs',
    lg: 'min-h-[46px] px-6 text-sm',
  }[size];
  return (
    <button
      type={type}
      className={`cg-btn inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full border font-medium disabled:cursor-not-allowed disabled:opacity-50 ${sizing} ${BUTTON_VARIANTS[variant]} ${className}`}
      {...rest}
    />
  );
};

export const Eyebrow: React.FC<{ rule?: boolean; className?: string; children: React.ReactNode }> = ({
  rule = false,
  className = '',
  children,
}) => (
  <p className={`eyebrow flex items-center gap-3 ${className}`}>
    {rule && <span className="h-px w-8 shrink-0 bg-line-strong" aria-hidden="true" />}
    <span>{children}</span>
  </p>
);

export const GoldPill: React.FC<{ className?: string; title?: string; children: React.ReactNode }> = ({
  className = '',
  title,
  children,
}) => (
  <span
    title={title}
    className={`inline-flex items-center gap-1.5 rounded-full border border-gold bg-gold-tint px-2.5 py-0.5 text-[11px] font-medium text-gold-ink ${className}`}
  >
    {children}
  </span>
);

interface SegmentedControlProps<T extends string> {
  label: string;
  value: T;
  options: Array<{ value: T; label: string; icon?: React.ReactNode }>;
  onChange: (value: T) => void;
}

export function SegmentedControl<T extends string>({
  label,
  value,
  options,
  onChange,
}: SegmentedControlProps<T>) {
  return (
    <div
      role="group"
      aria-label={label}
      className="inline-flex items-center rounded-full border border-line bg-sandstone p-0.5"
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(opt.value)}
            className={`cg-btn inline-flex min-h-[30px] items-center gap-1.5 rounded-full px-3.5 text-xs font-medium ${
              active ? 'bg-paper text-espresso shadow-soft' : 'text-muted hover:text-espresso'
            }`}
          >
            {opt.icon}
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

interface ToggleSwitchProps {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

export const ToggleSwitch: React.FC<ToggleSwitchProps> = ({ label, hint, checked, onChange }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    title={hint}
    onClick={() => onChange(!checked)}
    className="flex w-full items-center justify-between gap-3 rounded-lg py-1.5 text-left text-[13px] text-espresso"
  >
    <span>{label}</span>
    <span
      aria-hidden="true"
      className={`relative h-[18px] w-8 shrink-0 rounded-full border transition-colors ${
        checked ? 'border-espresso bg-espresso' : 'border-line-strong bg-sandstone'
      }`}
    >
      <span
        className={`absolute left-0.5 top-0.5 h-3 w-3 rounded-full transition-transform ${
          checked ? 'translate-x-[14px] bg-surface' : 'bg-line-strong'
        }`}
      />
    </span>
  </button>
);

interface SelectFieldProps<T extends string> {
  label: string;
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (value: T) => void;
}

export function SelectField<T extends string>({ label, value, options, onChange }: SelectFieldProps<T>) {
  return (
    <label className="block space-y-1.5">
      <span className="text-xs text-muted">{label}</span>
      <span className="relative block">
        <select
          value={value}
          onChange={(e) => onChange(e.target.value as T)}
          className="w-full appearance-none rounded-lg border border-line py-2 pl-3 pr-8 text-[13px] hover:border-line-strong"
        >
          {options.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        <ChevronDown
          className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted"
          aria-hidden="true"
        />
      </span>
    </label>
  );
}

export const PanelSection: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section className="space-y-3 border-b border-line px-4 py-5 last:border-b-0">
    <h3 className="eyebrow">{title}</h3>
    {children}
  </section>
);

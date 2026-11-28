"use client";

import type {
  ButtonHTMLAttributes,
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from "react";
import { useId } from "react";
import { cn } from "../careeros/utils";

export { cn };

export const STATUS_STYLES: Record<string, string> = {
  Saved: "bg-zinc-800/80 text-zinc-300 border-zinc-700",
  Tailored: "bg-indigo-500/15 text-indigo-300 border-indigo-500/30",
  Applied: "bg-sky-500/15 text-sky-300 border-sky-500/30",
  "Follow-up": "bg-amber-500/15 text-amber-300 border-amber-500/30",
  Interview: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  Offer: "bg-emerald-500/20 text-emerald-200 border-emerald-500/40",
  Rejected: "bg-rose-500/10 text-rose-300 border-rose-500/25",
  Ghosted: "bg-zinc-800/60 text-zinc-500 border-zinc-700/70",
};

export function StatusPill({ status, className }: { status: string; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap",
        STATUS_STYLES[status] ?? STATUS_STYLES.Saved,
        className,
      )}
    >
      {status}
    </span>
  );
}

type CardProps = {
  children: ReactNode;
  className?: string;
  as?: "section" | "div" | "article";
};

export function Card({ children, className, as: Tag = "section" }: CardProps) {
  return (
    <Tag className={cn("rounded-2xl border border-borderSubtle bg-surface", className)}>
      {children}
    </Tag>
  );
}

export function CardHeader({
  title,
  subtitle,
  icon,
  action,
  className,
}: {
  title: string;
  subtitle?: string;
  icon?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex items-start justify-between gap-3 px-5 pt-5", className)}>
      <div className="min-w-0">
        <h2 className="flex items-center gap-2 text-sm font-semibold tracking-tight text-zinc-100">
          {icon ? <i className={cn(icon, "text-base text-indigo-400")} /> : null}
          {title}
        </h2>
        {subtitle ? <p className="mt-1 text-xs leading-relaxed text-zinc-500">{subtitle}</p> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost" | "danger" | "success";
  size?: "sm" | "md";
  icon?: string;
};

export function Button({
  variant = "secondary",
  size = "md",
  icon,
  className,
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      type="button"
      className={cn(
        "inline-flex items-center justify-center gap-1.5 rounded-lg font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50",
        size === "sm" ? "px-2.5 py-1.5 text-xs" : "px-3.5 py-2 text-sm",
        variant === "primary" &&
          "border border-indigo-400/30 bg-indigo-500 text-white shadow-lg shadow-indigo-500/20 hover:bg-indigo-400",
        variant === "secondary" &&
          "border border-borderSubtle bg-elevated text-zinc-200 hover:border-borderHover hover:text-white",
        variant === "ghost" && "text-zinc-400 hover:bg-elevated hover:text-zinc-100",
        variant === "danger" &&
          "border border-rose-500/30 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20",
        variant === "success" &&
          "border border-emerald-500/30 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25",
        className,
      )}
      {...props}
    >
      {icon ? <i className={cn(icon, size === "sm" ? "text-sm" : "text-base")} /> : null}
      {children}
    </button>
  );
}

export function Badge({
  children,
  tone = "neutral",
  className,
}: {
  children: ReactNode;
  tone?: "neutral" | "indigo" | "green" | "amber" | "red" | "sky";
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide",
        tone === "neutral" && "border-zinc-700 bg-zinc-800/70 text-zinc-400",
        tone === "indigo" && "border-indigo-500/30 bg-indigo-500/10 text-indigo-300",
        tone === "green" && "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
        tone === "amber" && "border-amber-500/30 bg-amber-500/10 text-amber-300",
        tone === "red" && "border-rose-500/30 bg-rose-500/10 text-rose-300",
        tone === "sky" && "border-sky-500/30 bg-sky-500/10 text-sky-300",
        className,
      )}
    >
      {children}
    </span>
  );
}

export function Field({
  label,
  hint,
  children,
  className,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={cn("block", className)}>
      <span className="mb-1.5 flex items-baseline justify-between gap-2">
        <span className="text-[11px] font-medium uppercase tracking-wide text-zinc-500">{label}</span>
        {hint ? <span className="text-[10px] text-zinc-600">{hint}</span> : null}
      </span>
      {children}
    </label>
  );
}

const inputClass =
  "w-full rounded-lg border border-borderSubtle bg-canvas px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 outline-none transition-colors focus:border-indigo-500/60 focus:ring-2 focus:ring-indigo-500/15";

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cn(inputClass, className)} {...props} />;
}

export function Textarea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cn(inputClass, "min-h-24 resize-y leading-relaxed", className)} {...props} />;
}

export function Select({ className, children, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={cn(inputClass, "appearance-none pr-8", className)} {...props}>
      {children}
    </select>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
  description,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  description?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex w-full items-start justify-between gap-4 rounded-xl border border-borderSubtle bg-canvas/60 px-3.5 py-3 text-left transition-colors hover:border-borderHover"
    >
      <span className="min-w-0">
        <span className="block text-sm font-medium text-zinc-200">{label}</span>
        {description ? <span className="mt-0.5 block text-xs text-zinc-500">{description}</span> : null}
      </span>
      <span
        className={cn(
          "relative mt-0.5 h-5 w-9 shrink-0 rounded-full border transition-colors",
          checked ? "border-indigo-400/40 bg-indigo-500" : "border-zinc-700 bg-zinc-800",
        )}
      >
        <span
          className={cn(
            "absolute top-0.5 h-3.5 w-3.5 rounded-full bg-white shadow transition-all",
            checked ? "left-[18px]" : "left-0.5",
          )}
        />
      </span>
    </button>
  );
}

export function ProgressRing({
  value,
  max,
  label,
  caption,
}: {
  value: number;
  max: number;
  label: string;
  caption: string;
}) {
  const gradientId = useId().replace(/:/g, "");
  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  const ratio = max > 0 ? Math.min(1, Math.max(0, value / max)) : 0;

  return (
    <div className="flex items-center gap-5">
      <div className="relative h-32 w-32 shrink-0">
        <svg viewBox="0 0 120 120" className="h-32 w-32 -rotate-90">
          <circle cx="60" cy="60" r={radius} fill="none" stroke="#232329" strokeWidth="10" />
          <circle
            cx="60"
            cy="60"
            r={radius}
            fill="none"
            stroke={`url(#${gradientId})`}
            strokeWidth="10"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={circumference * (1 - ratio)}
            className="transition-all duration-500"
          />
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#818cf8" />
              <stop offset="100%" stopColor="#6366f1" />
            </linearGradient>
          </defs>
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="font-mono text-2xl font-semibold text-white">{value}</span>
          <span className="text-[10px] uppercase tracking-wide text-zinc-500">of {max}</span>
        </div>
      </div>
      <div className="min-w-0">
        <p className="text-sm font-semibold text-zinc-100">{label}</p>
        <p className="mt-1 text-xs leading-relaxed text-zinc-500">{caption}</p>
      </div>
    </div>
  );
}

const AVATAR_TONES = [
  "from-indigo-500/30 to-violet-500/20 text-indigo-200 border-indigo-500/30",
  "from-emerald-500/25 to-teal-500/15 text-emerald-200 border-emerald-500/30",
  "from-amber-500/25 to-orange-500/15 text-amber-200 border-amber-500/30",
  "from-sky-500/25 to-cyan-500/15 text-sky-200 border-sky-500/30",
  "from-rose-500/25 to-pink-500/15 text-rose-200 border-rose-500/30",
];

export function CompanyAvatar({
  company,
  size = "md",
}: {
  company: string;
  size?: "sm" | "md" | "lg";
}) {
  const seed = [...company].reduce((sum, char) => sum + char.charCodeAt(0), 0);
  const tone = AVATAR_TONES[seed % AVATAR_TONES.length];
  const initials =
    company
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((word) => word[0]?.toUpperCase())
      .join("") || "?";

  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-xl border bg-gradient-to-br font-semibold",
        tone,
        size === "sm" && "h-7 w-7 text-[10px]",
        size === "md" && "h-9 w-9 text-xs",
        size === "lg" && "h-12 w-12 text-sm",
      )}
      aria-hidden
    >
      {initials}
    </span>
  );
}

export function StatCard({
  label,
  value,
  sub,
  icon,
  tone = "indigo",
}: {
  label: string;
  value: string | number;
  sub?: string;
  icon: string;
  tone?: "indigo" | "amber" | "green" | "sky";
}) {
  return (
    <div className="rounded-xl border border-borderSubtle bg-surface px-4 py-3.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium uppercase tracking-wide text-zinc-500">{label}</span>
        <i
          className={cn(
            icon,
            "text-base",
            tone === "indigo" && "text-indigo-400",
            tone === "amber" && "text-amber-400",
            tone === "green" && "text-emerald-400",
            tone === "sky" && "text-sky-400",
          )}
        />
      </div>
      <div className="mt-1.5 font-mono text-2xl font-semibold text-zinc-100">{value}</div>
      {sub ? <p className="mt-0.5 text-[11px] text-zinc-500">{sub}</p> : null}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  body,
  children,
}: {
  icon: string;
  title: string;
  body: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-borderSubtle bg-surface/50 px-6 py-14 text-center">
      <span className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-borderSubtle bg-elevated">
        <i className={cn(icon, "text-xl text-indigo-400")} />
      </span>
      <h3 className="text-sm font-semibold text-zinc-200">{title}</h3>
      <p className="mt-1 max-w-md text-xs leading-relaxed text-zinc-500">{body}</p>
      {children ? <div className="mt-4 flex flex-wrap items-center justify-center gap-2">{children}</div> : null}
    </div>
  );
}

export function SectionLabel({ children }: { children: ReactNode }) {
  return (
    <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-600">{children}</p>
  );
}

export function Divider() {
  return <div className="h-px w-full bg-borderSubtle" />;
}

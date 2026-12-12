import { CalendarClock, Database, DatabaseZap, ShieldCheck, FileClock, LayoutDashboard, Radio, ScrollText, Smartphone, Sparkles, Warehouse, Waves, Zap, type LucideIcon } from "lucide-react";
import { KINDS, type NodeKind } from "../engine";

/** One consistent icon per component kind. */
export const KIND_ICON: Record<NodeKind, LucideIcon> = {
  oltp: Database,
  events: Smartphone,
  cdc: Radio,
  extract: FileClock,
  kafka: ScrollText,
  flink: Waves,
  spark: Sparkles,
  lake: DatabaseZap,
  warehouse: Warehouse,
  redis: Zap,
  bi: LayoutDashboard,
  quality: ShieldCheck,
  airflow: CalendarClock,
};

/** A small rounded tile in the component's colour - the visual identity of a kind everywhere in the app. */
export function KindIcon({ kind, size = 16, className = "" }: { kind: NodeKind; size?: number; className?: string }) {
  const Icon = KIND_ICON[kind];
  return (
    <span className={`kind-icon ${className}`} style={{ ["--kind" as string]: KINDS[kind].color }}>
      <Icon size={size} strokeWidth={2} />
    </span>
  );
}

export function Logo({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden className="logo">
      <rect width="32" height="32" rx="8" fill="var(--accent)" />
      <path d="M7 11h6v10H7zm12 0h6v10h-6z" fill="var(--on-accent)" />
      <path d="M13 16h6" stroke="var(--on-accent)" strokeWidth="2.4" />
    </svg>
  );
}

import type { ComponentType, ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { Link } from "react-router-dom";
import { Skeleton } from "@/components/ui/skeleton";

interface SummaryCardProps {
  title: string;
  /** The page with all the details. */
  to: string;
  icon: ComponentType<{ className?: string }>;
  value: string;
  loading: boolean;
  children: ReactNode;
}

export function SummaryCard({ title, to, icon: Icon, value, loading, children }: SummaryCardProps) {
  return (
    <Link
      to={to}
      className="group flex flex-1 flex-col gap-3 rounded-lg border border-border bg-card p-5 shadow-sm transition-colors hover:border-muted-foreground/30"
    >
      <div className="flex items-center gap-2">
        <Icon className="h-4 w-4 text-muted-foreground" />
        <h3 className="text-sm font-semibold text-foreground">{title}</h3>
        <ArrowRight className="ml-auto h-4 w-4 text-muted-foreground group-hover:text-foreground" />
      </div>
      {loading ? (
        <Skeleton className="h-8 w-32" />
      ) : (
        <>
          <p className="text-2xl font-semibold text-foreground">{value}</p>
          <div className="text-sm text-muted-foreground">{children}</div>
        </>
      )}
    </Link>
  );
}

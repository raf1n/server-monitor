import { useState } from "react";
import { Globe, Plus, Trash2 } from "lucide-react";
import { useAppSelector } from "@/store";
import { selectUser } from "@/features/auth/authSelectors";
import {
  useAddSiteCheckMutation,
  useListSiteChecksQuery,
  useRemoveSiteCheckMutation,
  type SiteCheck,
} from "@/features/site-checks/siteChecksApi";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

const DAY_MS = 86_400_000;

const STATUS: Record<SiteCheck["status"] | "retrying", { label: string; className: string }> = {
  up: { label: "Up", className: "bg-success/15 text-success border-success/30" },
  down: { label: "Down", className: "bg-destructive/15 text-destructive border-destructive/30" },
  // One failed check. The next one decides whether the site is down.
  retrying: { label: "Retrying", className: "bg-warning/15 text-warning border-warning/30" },
  pending: { label: "Checking", className: "bg-muted text-muted-foreground border-border" },
};

function certificateText(expiresAt: string | null): { text: string; className: string } | null {
  if (!expiresAt) return null;
  const days = Math.floor((new Date(expiresAt).getTime() - Date.now()) / DAY_MS);
  if (days < 0) return { text: "Certificate expired", className: "text-destructive" };
  return {
    text: `Certificate valid for ${days} day${days === 1 ? "" : "s"}`,
    className: days <= 3 ? "text-destructive" : days <= 14 ? "text-warning" : "",
  };
}

function errorText(error: unknown): string {
  const message = (error as { data?: { message?: string | string[] } })?.data?.message;
  return (Array.isArray(message) ? message[0] : message) ?? "Could not add this website";
}

export function WebsitesPage() {
  const isAdmin = useAppSelector(selectUser)?.role === "admin";
  const { data: sites = [], isLoading } = useListSiteChecksQuery(undefined, {
    skip: import.meta.env.VITE_API_URL === undefined,
    pollingInterval: 15_000,
  });
  const [addSite, { isLoading: adding, error }] = useAddSiteCheckMutation();
  const [removeSite] = useRemoveSiteCheckMutation();
  const [url, setUrl] = useState("");

  const handleAdd = async (event: React.FormEvent) => {
    event.preventDefault();
    const address = url.trim();
    if (!address) return;
    const result = await addSite(/^https?:\/\//i.test(address) ? address : `https://${address}`);
    if (!("error" in result)) setUrl("");
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold text-foreground">Websites</h1>
        <p className="text-sm text-muted-foreground">
          Checked every minute. You get an alert when a website stops working, and 14 and 3 days
          before its SSL certificate expires.
        </p>
      </div>

      {isAdmin && (
        <form onSubmit={handleAdd} className="space-y-2">
          <div className="flex gap-2">
            <Input
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://example.com"
              aria-label="Website address"
              className="max-w-md"
            />
            <Button type="submit" disabled={adding || !url.trim()} className="gap-2">
              <Plus className="h-4 w-4" /> {adding ? "Checking..." : "Add website"}
            </Button>
          </div>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {errorText(error)}
            </p>
          )}
        </form>
      )}

      {sites.length === 0 ? (
        !isLoading && (
          <Card className="flex flex-col items-center gap-2 border-border py-16 text-center">
            <Globe className="h-8 w-8 text-muted-foreground/50" />
            <p className="text-sm font-medium text-muted-foreground">No websites yet</p>
          </Card>
        )
      ) : (
        <div className="space-y-2">
          {sites.map((site) => {
            const status = STATUS[site.status === "up" && site.error ? "retrying" : site.status];
            const certificate = certificateText(site.certExpiresAt);
            return (
              <Card key={site.id} className="flex items-center gap-4 border-border p-4">
                <Badge variant="outline" className={cn("shrink-0", status.className)}>
                  {status.label}
                </Badge>
                <div className="min-w-0 flex-1">
                  <a
                    href={site.url}
                    target="_blank"
                    rel="noreferrer"
                    className="block truncate text-sm font-medium text-foreground hover:underline"
                  >
                    {site.url}
                  </a>
                  <p className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                    {site.error && <span className="text-destructive">Problem: {site.error}</span>}
                    {site.responseMs !== null && <span>{site.responseMs} ms</span>}
                    {certificate && (
                      <span className={certificate.className}>{certificate.text}</span>
                    )}
                    {site.checkedAt && (
                      <span>Checked {new Date(site.checkedAt).toLocaleTimeString()}</span>
                    )}
                  </p>
                </div>
                {isAdmin && (
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => removeSite(site.id)}
                    aria-label={`Remove ${site.url}`}
                    className="shrink-0 text-muted-foreground hover:text-destructive"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}

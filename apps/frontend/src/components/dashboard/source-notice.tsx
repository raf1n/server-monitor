import { AlertTriangle } from "lucide-react";
import type { SourceStatus } from "@/lib/types";

const TEXT = {
  docker: {
    no_permission:
      "The agent is not allowed to read Docker, so containers are hidden. Add its user to the docker group and restart the agent, or reinstall the agent with sudo.",
    error: "Docker did not answer the last time the agent asked. It tries again with every report.",
  },
  pm2: {
    no_permission:
      "Another user on this server runs PM2, and the agent is not allowed to read it. Install the agent as that user to see those apps.",
    error: "PM2 did not answer the last time the agent asked. It tries again with every report.",
  },
};

/** Says why data is missing, so an empty list is not mistaken for "nothing is running". */
export function SourceNotice({
  source,
  status,
}: {
  source: keyof typeof TEXT;
  status: SourceStatus | undefined;
}) {
  if (status !== "no_permission" && status !== "error") return null;
  return (
    <div
      role="status"
      className="flex items-start gap-2 rounded-lg border border-warning/30 bg-warning/10 p-3 text-sm text-foreground"
    >
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
      <p>{TEXT[source][status]}</p>
    </div>
  );
}

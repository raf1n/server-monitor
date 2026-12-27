import { useState } from "react";
import { MoreVertical, Pause, Play, Tag, Trash2 } from "lucide-react";
import { useAppDispatch, useAppSelector } from "@/store";
import { useDeleteServerMutation, useUpdateServerMutation } from "@/features/servers/serversApi";
import { selectSelectedId, selectServers } from "@/features/servers/serversSelectors";
import { selectServer } from "@/features/servers/serversSlice";
import type { ServerInfo } from "@/lib/types";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type OpenDialog = "label" | "disable" | "delete" | null;

const TEXT = {
  label: {
    title: "Label",
    description:
      "Shown instead of the server's own name, also in alerts. Leave it empty to remove it.",
    action: "Save",
  },
  disable: {
    title: "Disable",
    description:
      "Its reports are ignored and it raises no alerts, until you enable it again. Its history is kept. The agent keeps running on the server.",
    action: "Disable",
  },
  delete: {
    title: "Delete",
    description:
      "This deletes its metrics, alerts and settings, and revokes the API keys made for this server. It cannot be undone. Uninstall the agent as well: with a key for all servers, the server would come back.",
    action: "Delete",
  },
};

/** The menu of one server, for admins. */
export function ServerActions({ server }: { server: ServerInfo }) {
  const dispatch = useAppDispatch();
  const servers = useAppSelector(selectServers);
  const selectedId = useAppSelector(selectSelectedId);
  const [updateServer, { isLoading: updating }] = useUpdateServerMutation();
  const [deleteServer, { isLoading: deleting }] = useDeleteServerMutation();
  const [open, setOpen] = useState<OpenDialog>(null);
  const [label, setLabel] = useState("");
  const [failed, setFailed] = useState(false);

  const show = (dialog: OpenDialog) => {
    setFailed(false);
    setLabel(server.label ?? "");
    setOpen(dialog);
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setFailed(false);
    try {
      if (open === "label") await updateServer({ id: server.id, label }).unwrap();
      if (open === "disable") await updateServer({ id: server.id, disabled: true }).unwrap();
      if (open === "delete") {
        await deleteServer(server.id).unwrap();
        // Also moves the live connection to a server that still exists.
        if (selectedId === server.id) {
          dispatch(selectServer(servers.find((s) => s.id !== server.id)?.id ?? ""));
        }
      }
      setOpen(null);
    } catch {
      setFailed(true);
    }
  };

  const text = open && TEXT[open];

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 text-muted-foreground"
            aria-label={`Manage ${server.name}`}
          >
            <MoreVertical className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => show("label")}>
            <Tag className="mr-2 h-4 w-4" /> {server.label ? "Edit label" : "Add label"}
          </DropdownMenuItem>
          {server.disabled ? (
            <DropdownMenuItem onSelect={() => updateServer({ id: server.id, disabled: false })}>
              <Play className="mr-2 h-4 w-4" /> Enable
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem onSelect={() => show("disable")}>
              <Pause className="mr-2 h-4 w-4" /> Disable
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem className="text-destructive" onSelect={() => show("delete")}>
            <Trash2 className="mr-2 h-4 w-4" /> Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={open !== null} onOpenChange={(isOpen) => !isOpen && setOpen(null)}>
        <DialogContent>
          {text && (
            <form onSubmit={handleSubmit} className="space-y-4">
              <DialogHeader>
                <DialogTitle>
                  {text.title}: {server.name}
                </DialogTitle>
                <DialogDescription>{text.description}</DialogDescription>
              </DialogHeader>
              {open === "label" && (
                <div className="space-y-2">
                  <Label htmlFor="server-label">Label</Label>
                  <Input
                    id="server-label"
                    value={label}
                    maxLength={60}
                    placeholder="e.g. Shop server"
                    onChange={(e) => setLabel(e.target.value)}
                  />
                </div>
              )}
              {failed && (
                <p role="alert" className="text-sm text-destructive">
                  That did not work. Try again.
                </p>
              )}
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setOpen(null)}>
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant={open === "delete" ? "destructive" : "default"}
                  disabled={updating || deleting}
                >
                  {text.action}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

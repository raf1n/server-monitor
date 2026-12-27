import { useState, useEffect } from "react";
import { Save, User } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { useGetProfileQuery, useUpdateProfileMutation } from "@/features/users/usersApi";

function errorText(err: unknown): string {
  const message = (err as { data?: { message?: string | string[] } }).data?.message;
  if (Array.isArray(message)) return message.join(", ");
  return message ?? "Could not update the profile";
}

export function ProfilePage() {
  const { data: profile, isLoading } = useGetProfileQuery();
  const [updateProfile, { isLoading: saving }] = useUpdateProfileMutation();
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  useEffect(() => {
    if (!profile) return;
    setUsername(profile.username);
    setEmail(profile.email || "");
  }, [profile]);

  const handleSave = async () => {
    setMessage(null);
    try {
      await updateProfile({
        username: username !== profile?.username ? username : undefined,
        email: email !== (profile?.email || "") ? email : undefined,
        currentPassword: currentPassword || undefined,
        newPassword: newPassword || undefined,
      }).unwrap();
      setCurrentPassword("");
      setNewPassword("");
      setMessage({
        type: "success",
        text: newPassword
          ? "Password changed. Your other devices have been logged out."
          : "Profile updated",
      });
    } catch (err) {
      setMessage({ type: "error", text: errorText(err) });
    }
  };

  if (isLoading) {
    return <div className="text-sm text-muted-foreground p-4">Loading...</div>;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold text-foreground">Profile</h1>
        <p className="text-sm text-muted-foreground">Manage your account settings</p>
      </div>

      <Card className="border-border max-w-lg">
        <div className="flex items-center gap-3 border-b border-border px-5 py-4">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <User className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-foreground">Account</h3>
            <p className="text-xs text-muted-foreground">
              Update your username, email, and password
            </p>
          </div>
        </div>

        <div className="space-y-4 p-5">
          <div className="space-y-2">
            <Label htmlFor="username">Username</Label>
            <Input id="username" value={username} onChange={(e) => setUsername(e.target.value)} />
          </div>

          <div className="space-y-2">
            <Label htmlFor="email">Email</Label>
            <Input
              id="email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="your@email.com"
            />
          </div>

          <Separator />

          <div className="space-y-2">
            <Label htmlFor="currentPassword">Current Password</Label>
            <Input
              id="currentPassword"
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Required to change password"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="newPassword">New Password</Label>
            <Input
              id="newPassword"
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Leave blank to keep current"
            />
          </div>

          {message && (
            <p
              className={
                message.type === "success" ? "text-sm text-success" : "text-sm text-destructive"
              }
            >
              {message.text}
            </p>
          )}

          <Button onClick={handleSave} disabled={saving} className="gap-1.5">
            <Save className="h-4 w-4" />
            {saving ? "Saving..." : "Save Changes"}
          </Button>
        </div>
      </Card>
    </div>
  );
}

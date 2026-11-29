"use client";

import { Building2Icon, Loader2Icon, LogOutIcon, RefreshCwIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { loadMe, signOut } from "@/lib/session";
import { useAuth } from "@/stores/auth";

/** Signed in, but no business to open: says which account it is, why, and what the owner does. */
export function NoAccess() {
  const me = useAuth((s) => s.me);
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const blocked = me?.no_access ?? [];
  const suspended = blocked.filter((b) => b.reason === "suspended");
  const inactive = blocked.filter((b) => b.reason === "business_inactive");
  return (
    <Card className="mx-auto mt-10 max-w-lg">
      <CardContent className="space-y-4 p-6 text-center">
        <span className="mx-auto flex size-12 items-center justify-center rounded-full bg-primary-soft text-primary"><Building2Icon className="size-6" /></span>
        <div>
          <p className="text-lg font-semibold">No business to open yet</p>
          <p className="mt-1 text-sm text-muted-foreground">Signed in as <b className="text-foreground">{me?.user.full_name}</b> ({me?.user.email})</p>
        </div>
        <div className="space-y-2 rounded-lg bg-muted/60 p-3 text-left text-sm">
          {suspended.length > 0 ? (
            <p>Your access to <b>{suspended.map((b) => b.business_name).join(", ")}</b> is <b className="text-destructive">suspended</b>.
              The owner can turn it back on: <b>Users &amp; permissions</b> → find your name → <b>Reactivate</b>.</p>
          ) : inactive.length > 0 ? (
            <p><b>{inactive.map((b) => b.business_name).join(", ")}</b> is closed or archived. Ask the owner.</p>
          ) : (
            <p>This account is not added to any business. The owner should open <b>Users &amp; permissions</b> → <b>Invite</b> and enter
              exactly <b>{me?.user.email}</b> (for salespeople choose the role <b>Field salesperson / MR</b>).</p>
          )}
          <p className="text-xs text-muted-foreground">Then press “Check again” — no need to sign out.</p>
        </div>
        <div className="flex justify-center gap-2">
          <Button disabled={busy} onClick={async () => { setBusy(true); try { const m = await loadMe(); if (m.businesses.length) router.refresh(); } finally { setBusy(false); } }}>
            {busy ? <Loader2Icon className="animate-spin" /> : <RefreshCwIcon />} Check again</Button>
          <Button variant="outline" onClick={async () => { await signOut(); router.replace("/login"); }}><LogOutIcon /> Sign out</Button>
        </div>
      </CardContent>
    </Card>
  );
}

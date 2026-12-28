"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, X } from "lucide-react";
import { toast } from "sonner";

import { Notice } from "@/components/certificates/certificates-page-client";
import { api, type College } from "@/components/certificates/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

interface AccessData {
  roles: { key: string; name: string; description: string }[];
  staff: {
    id: string;
    full_name: string | null;
    email: string;
    grants: { id: string; role_key: string; college_id: string | null }[];
  }[];
}

const ALL = "__all__";

export function AccessPanel({ colleges }: { colleges: College[] }) {
  const queryClient = useQueryClient();
  const key = ["certificates", "access"];
  const access = useQuery({ queryKey: key, queryFn: () => api<AccessData>("/api/certificates/access") });
  const [search, setSearch] = React.useState("");
  const [roleKey, setRoleKey] = React.useState("cert_uploader");
  const [collegeId, setCollegeId] = React.useState(ALL);

  const grant = useMutation({
    mutationFn: (userId: string) =>
      api("/api/certificates/access", {
        method: "POST",
        body: JSON.stringify({ userId, roleKey, collegeId: collegeId === ALL ? null : collegeId }),
      }),
    onSuccess: () => {
      toast.success("Access given");
      void queryClient.invalidateQueries({ queryKey: key });
    },
    onError: (error: Error) => toast.error(error.message),
  });
  const revoke = useMutation({
    mutationFn: (grantId: string) => api(`/api/certificates/access?id=${grantId}`, { method: "DELETE" }),
    onSuccess: () => {
      toast.success("Access removed");
      void queryClient.invalidateQueries({ queryKey: key });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  if (access.isLoading) return <Skeleton className="h-48 w-full" />;
  if (access.error) return <Notice>{(access.error as Error).message}</Notice>;

  const roles = new Map(access.data!.roles.map((r) => [r.key, r.name]));
  const collegeNames = new Map(colleges.map((c) => [c.id, c.name]));
  const needle = search.trim().toLowerCase();
  const staff = access.data!.staff.filter(
    (s) => !needle || `${s.full_name ?? ""} ${s.email}`.toLowerCase().includes(needle),
  );

  return (
    <div className="flex flex-col gap-4">
      <p className="max-w-2xl text-sm text-muted-foreground">
        Staff also need the Certificates module (Users page). The role decides what they can do here: an Uploader
        creates batches, adds students, enters grades and submits them. An Approver approves students and generates
        their certificates.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Input className="w-64" placeholder="Search staff" value={search} onChange={(e) => setSearch(e.target.value)} />
        <span className="ml-auto text-sm text-muted-foreground">Give</span>
        <Select value={roleKey} onValueChange={setRoleKey}>
          <SelectTrigger className="w-52" aria-label="Role to give">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {access.data!.roles.map((r) => (
              <SelectItem key={r.key} value={r.key}>
                {r.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <span className="text-sm text-muted-foreground">for</span>
        <Select value={collegeId} onValueChange={setCollegeId}>
          <SelectTrigger className="w-56" aria-label="College">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All colleges</SelectItem>
            {colleges.map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Staff</TableHead>
              <TableHead>Certificate access</TableHead>
              <TableHead className="w-24" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {staff.map((s) => (
              <TableRow key={s.id}>
                <TableCell>
                  <p className="font-medium">{s.full_name || s.email}</p>
                  <p className="text-xs text-muted-foreground">{s.email}</p>
                </TableCell>
                <TableCell>
                  <div className="flex flex-wrap gap-1.5">
                    {s.grants.length === 0 ? <span className="text-sm text-muted-foreground">None</span> : null}
                    {s.grants.map((g) => (
                      <Badge key={g.id} variant="secondary" className="gap-1 pr-1">
                        {roles.get(g.role_key) ?? g.role_key}
                        <span className="font-normal text-muted-foreground">
                          · {g.college_id ? collegeNames.get(g.college_id) ?? "One college" : "All colleges"}
                        </span>
                        <button
                          type="button"
                          className="rounded p-0.5 hover:bg-background"
                          aria-label={`Remove ${roles.get(g.role_key) ?? g.role_key} from ${s.full_name ?? s.email}`}
                          disabled={revoke.isPending}
                          onClick={() => revoke.mutate(g.id)}
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </Badge>
                    ))}
                  </div>
                </TableCell>
                <TableCell>
                  <Button size="sm" variant="outline" disabled={grant.isPending} onClick={() => grant.mutate(s.id)}>
                    <Plus className="mr-1 h-3 w-3" />
                    Give
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

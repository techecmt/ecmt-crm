"use client";

import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { Building2, ChevronRight, Clock, Undo2 } from "lucide-react";

import { AccessPanel } from "@/components/certificates/access-panel";
import { BatchesPanel } from "@/components/certificates/batches-panel";
import { api, can, type ApprovalQueueItem, type CertScope, type College } from "@/components/certificates/client";
import { TemplatesPanel } from "@/components/certificates/templates-panel";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

type Tab = "batches" | "templates" | "access";

/**
 * College, tab and open batch live in the URL (?college=&tab=&batch=) so a
 * batch can be linked to, and back/refresh keep the user where they were.
 */
export function useCertificatesUrl() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const set = React.useCallback(
    (changes: Record<string, string | null>, mode: "push" | "replace" = "push") => {
      const next = new URLSearchParams(params.toString());
      for (const [key, value] of Object.entries(changes)) {
        if (value) next.set(key, value);
        else next.delete(key);
      }
      const url = `${pathname}${next.size ? `?${next.toString()}` : ""}`;
      if (mode === "replace") router.replace(url, { scroll: false });
      else router.push(url, { scroll: false });
    },
    [params, pathname, router],
  );
  return { params, set };
}

export function CertificatesPageClient() {
  const { params, set } = useCertificatesUrl();
  const { data, isLoading, error } = useQuery({
    queryKey: ["certificates", "scope"],
    queryFn: () => api<{ scope: CertScope; colleges: College[] }>("/api/certificates/courses"),
  });

  const colleges = data?.colleges ?? [];
  const requested = params.get("college");
  const collegeId = colleges.some((c) => c.id === requested) ? requested! : colleges[0]?.id ?? "";
  const scope = data?.scope;
  const hasAccess = (scope?.permissions.length ?? 0) > 0;
  const canManageAccess = can(scope, "roles.manage");
  const requestedTab = params.get("tab") as Tab | null;
  const tab: Tab =
    requestedTab === "templates" || (requestedTab === "access" && canManageAccess) ? requestedTab : "batches";

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 p-4 md:p-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight">Certificates</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Add students and enter their results, then submit them for approval. Certificates and lists are made only
            for approved students. Certificate numbers lock when a student is added.
          </p>
        </div>
        {colleges.length > 1 ? (
          <div className="flex items-center gap-2">
            <Building2 className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
            <Select
              value={collegeId}
              onValueChange={(value) => set({ college: value, batch: null })}
            >
              <SelectTrigger className="w-full sm:w-64" aria-label="College">
                <SelectValue placeholder="Choose a college" />
              </SelectTrigger>
              <SelectContent>
                {colleges.map((college) => (
                  <SelectItem key={college.id} value={college.id}>
                    {college.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : null}
      </header>

      {isLoading ? (
        <div className="space-y-4">
          <Skeleton className="h-9 w-72" />
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            {Array.from({ length: 5 }, (_, i) => (
              <Skeleton key={i} className="h-20" />
            ))}
          </div>
          <Skeleton className="h-72 w-full" />
        </div>
      ) : error ? (
        <Notice>{(error as Error).message}</Notice>
      ) : !hasAccess ? (
        <Notice>
          You have the Certificates module but no certificate role yet. Ask a certificate admin to give you the
          Uploader or Approver role under Certificates → Access.
        </Notice>
      ) : !collegeId ? (
        <Notice>No college has certificate courses yet.</Notice>
      ) : (
        <>
        <ApprovalQueue
          scope={scope!}
          openBatchId={params.get("batch")}
          onOpen={(item) => set({ college: item.collegeId, tab: null, batch: item.intakeId })}
        />
        <Tabs value={tab} onValueChange={(value) => set({ tab: value === "batches" ? null : value, batch: null })}>
          <TabsList>
            <TabsTrigger value="batches">Batches</TabsTrigger>
            <TabsTrigger value="templates">Templates</TabsTrigger>
            {canManageAccess ? <TabsTrigger value="access">Access</TabsTrigger> : null}
          </TabsList>
          <TabsContent value="batches" className="mt-5">
            <BatchesPanel key={collegeId} collegeId={collegeId} scope={scope!} />
          </TabsContent>
          <TabsContent value="templates" className="mt-5">
            <TemplatesPanel collegeId={collegeId} scope={scope!} />
          </TabsContent>
          {canManageAccess ? (
            <TabsContent value="access" className="mt-5">
              <AccessPanel colleges={colleges} />
            </TabsContent>
          ) : null}
        </Tabs>
        </>
      )}
    </div>
  );
}

/**
 * What is waiting for this person, in every college they can see: students to
 * approve for approvers, students sent back for everyone who enters data.
 */
function ApprovalQueue({
  scope,
  openBatchId,
  onOpen,
}: {
  scope: CertScope;
  openBatchId: string | null;
  onOpen: (item: ApprovalQueueItem) => void;
}) {
  const { data } = useQuery({
    queryKey: ["certificates", "approvals"],
    queryFn: () => api<{ queue: ApprovalQueueItem[] }>("/api/certificates/approvals"),
    refetchInterval: 60_000,
  });
  const queue = (data?.queue ?? []).filter((item) => item.intakeId !== openBatchId);
  const groups = [
    {
      key: "submitted" as const,
      title: "Waiting for your approval",
      icon: Clock,
      show: can(scope, "issue.approve"),
    },
    {
      key: "returned" as const,
      title: "Sent back to be fixed",
      icon: Undo2,
      show: can(scope, "students.write"),
    },
  ].map((g) => ({ ...g, items: g.show ? queue.filter((item) => item[g.key] > 0) : [] }));

  return groups.map(({ key, title, icon: Icon, items }) =>
    items.length === 0 ? null : (
      <section
        key={key}
        aria-label={title}
        className="flex flex-col gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200 sm:flex-row sm:items-center sm:gap-4"
      >
        <h2 className="flex shrink-0 items-center gap-2 text-sm font-semibold">
          <Icon className="h-4 w-4" aria-hidden />
          {title}
        </h2>
        <div className="flex min-w-0 flex-wrap gap-2">
          {items.map((item) => (
            <Button
              key={item.intakeId}
              size="sm"
              variant="outline"
              className="bg-background text-foreground"
              onClick={() => onOpen(item)}
            >
              <span className="font-mono">{item.batch}</span>
              <span className="text-muted-foreground">
                {item[key]} {item[key] === 1 ? "student" : "students"}
              </span>
              <ChevronRight className="h-4 w-4" aria-hidden />
            </Button>
          ))}
        </div>
      </section>
    ),
  );
}

export function Notice({ children }: { children: React.ReactNode }) {
  return (
    <p
      role="status"
      className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200"
    >
      {children}
    </p>
  );
}

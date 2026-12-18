"use client";

import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { Building2 } from "lucide-react";

import { AccessPanel } from "@/components/certificates/access-panel";
import { BatchesPanel } from "@/components/certificates/batches-panel";
import { api, can, type CertScope, type College } from "@/components/certificates/client";
import { TemplatesPanel } from "@/components/certificates/templates-panel";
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
            Create batches, add students and enter grades. Certificate numbers lock when a student is added; the
            certificate and mark sheet are generated only for students who passed.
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
          Academic manager role under Certificates → Access.
        </Notice>
      ) : !collegeId ? (
        <Notice>No college has certificate courses yet.</Notice>
      ) : (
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
      )}
    </div>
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

"use client";

import * as React from "react";
import { Download, Minus, Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

type View = "template" | "sample";

/**
 * Shows a template in the browser, no download needed.
 *   Template          the Word file as designed, {{fields}} visible; a PDF when
 *                     the renderer is set up, because the browser drawing
 *                     leaves out Word text boxes
 *   Sample student    filled with the sample student; the real PDF when the
 *                     renderer is set up, otherwise the filled Word file
 * Word files are drawn by docx-preview with the fonts installed on this
 * computer, so it is a close guide; the PDF is the exact result.
 */
export function TemplatePreviewDialog({
  templateId,
  name,
  rendererConfigured,
  open,
  onOpenChange,
}: {
  templateId: string;
  name: string;
  rendererConfigured: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [view, setView] = React.useState<View>("template");
  const [zoom, setZoom] = React.useState<number | null>(null);
  const [state, setState] = React.useState<{ loading: boolean; error: string | null; pdfUrl: string | null }>({
    loading: false,
    error: null,
    pdfUrl: null,
  });
  const bodyRef = React.useRef<HTMLDivElement>(null);
  const styleRef = React.useRef<HTMLDivElement>(null);
  const viewportRef = React.useRef<HTMLDivElement>(null);

  const url =
    view === "template"
      ? rendererConfigured
        ? `/api/certificates/templates/${templateId}/preview?blank=1&inline=1`
        : `/api/certificates/templates/${templateId}/file?inline=1`
      : `/api/certificates/templates/${templateId}/preview?inline=1`;
  const downloadUrl =
    view === "template"
      ? `/api/certificates/templates/${templateId}/file`
      : `/api/certificates/templates/${templateId}/preview`;

  React.useEffect(() => {
    if (!open) return;
    let cancelled = false;
    let objectUrl: string | null = null;
    setState({ loading: true, error: null, pdfUrl: null });
    setZoom(null);

    (async () => {
      const response = await fetch(url, { cache: "no-store" });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || `Could not load the preview (${response.status})`);
      }
      const blob = await response.blob();
      if (cancelled) return;

      if (response.headers.get("Content-Type")?.includes("application/pdf")) {
        objectUrl = URL.createObjectURL(blob);
        setState({ loading: false, error: null, pdfUrl: objectUrl });
        return;
      }

      const body = bodyRef.current;
      const styles = styleRef.current;
      if (!body || !styles) return;
      body.replaceChildren();
      styles.replaceChildren();
      const { renderAsync } = await import("docx-preview");
      await renderAsync(blob, body, styles, {
        className: "docx",
        inWrapper: true,
        breakPages: true,
        ignoreLastRenderedPageBreak: true,
        renderHeaders: true,
        renderFooters: true,
        useBase64URL: true,
        experimental: true,
      });
      if (cancelled) return;
      setState({ loading: false, error: null, pdfUrl: null });
    })().catch((error: unknown) => {
      if (!cancelled) {
        setState({ loading: false, error: error instanceof Error ? error.message : "Could not show the preview", pdfUrl: null });
      }
    });

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [open, url]);

  // Fit the page width to the window the first time a Word preview is drawn.
  React.useEffect(() => {
    if (state.loading || state.error || state.pdfUrl || zoom !== null) return;
    const page = bodyRef.current?.querySelector<HTMLElement>("section.docx");
    const viewport = viewportRef.current;
    if (!page || !viewport) return;
    const fit = (viewport.clientWidth - 48) / page.offsetWidth;
    setZoom(Math.max(0.3, Math.min(1, Math.round(fit * 20) / 20)));
  }, [state, zoom]);

  const isWord = !state.pdfUrl;
  const scale = zoom ?? 1;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[92vh] max-w-6xl flex-col gap-3 overflow-hidden p-4 sm:max-w-6xl sm:p-6">
        <DialogHeader className="space-y-1 text-left">
          <DialogTitle>{name}</DialogTitle>
          <DialogDescription>
            {view === "template"
              ? "The Word file as designed. The {{fields}} are filled when a certificate is generated."
              : rendererConfigured
                ? "Filled with a sample student, rendered to PDF exactly as certificates will be."
                : "Filled with a sample student."}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <Tabs value={view} onValueChange={(v) => setView(v as View)}>
            <TabsList>
              <TabsTrigger value="template">Template</TabsTrigger>
              <TabsTrigger value="sample">Sample student</TabsTrigger>
            </TabsList>
          </Tabs>
          <div className="flex items-center gap-2">
            {isWord && !state.loading && !state.error ? (
              <div className="flex items-center gap-1">
                <Button
                  size="icon"
                  variant="outline"
                  className="h-8 w-8"
                  aria-label="Zoom out"
                  onClick={() => setZoom(Math.max(0.3, Math.round((scale - 0.1) * 10) / 10))}
                >
                  <Minus className="h-4 w-4" />
                </Button>
                <span className="w-12 text-center text-sm tabular-nums">{Math.round(scale * 100)}%</span>
                <Button
                  size="icon"
                  variant="outline"
                  className="h-8 w-8"
                  aria-label="Zoom in"
                  onClick={() => setZoom(Math.min(2, Math.round((scale + 0.1) * 10) / 10))}
                >
                  <Plus className="h-4 w-4" />
                </Button>
              </div>
            ) : null}
            <Button size="sm" variant="outline" asChild>
              <a href={downloadUrl}>
                <Download className="mr-2 h-4 w-4" />
                Download
              </a>
            </Button>
          </div>
        </div>

        <div ref={viewportRef} className="relative min-h-0 flex-1 overflow-auto rounded-md border bg-muted/40">
          {state.loading ? (
            <div className="absolute inset-0 space-y-3 p-6">
              <Skeleton className="mx-auto h-[70%] w-[70%]" />
            </div>
          ) : null}
          {state.error ? <p className="p-6 text-sm text-red-700 dark:text-red-400">{state.error}</p> : null}
          {state.pdfUrl ? <iframe title={`${name} preview`} src={`${state.pdfUrl}#navpanes=0&view=Fit`} className="h-full w-full" /> : null}
          <div ref={styleRef} />
          <div
            ref={bodyRef}
            className={`certificate-docx-preview ${isWord && !state.error ? "" : "hidden"}`}
            style={{ zoom: scale }}
          />
        </div>

        {isWord ? (
          <p className="text-xs text-muted-foreground">
            Drawn in the browser with the fonts installed on this computer, so fonts not installed here show as a
            substitute. The PDF from the renderer is the exact result.
          </p>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

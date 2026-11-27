"use client";

import * as React from "react";
import { ChevronLeft, Folder, Play, Users } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useProfiles } from "@/lib/hooks/use-profiles";
import type { RecordingCourseFolder } from "@/lib/recordings/library";

type LibraryResponse = { courses?: RecordingCourseFolder[]; error?: string };
type GrantsResponse = { grants?: Record<string, string[]>; error?: string };

export function ClassRecordingsPageClient({
  canManageAccess,
}: {
  canManageAccess: boolean;
}) {
  const [courses, setCourses] = React.useState<RecordingCourseFolder[] | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [courseCode, setCourseCode] = React.useState<string | null>(null);
  const [date, setDate] = React.useState<string | null>(null);
  const [video, setVideo] = React.useState<{ name: string; url: string } | null>(null);
  const [accessOpen, setAccessOpen] = React.useState(false);

  const load = React.useCallback(async () => {
    const res = await fetch("/api/class-recordings");
    const body = (await res.json()) as LibraryResponse;
    if (!res.ok) {
      setError(body.error || "Could not load recordings");
      setCourses([]);
      return;
    }
    setError(null);
    setCourses(body.courses ?? []);
  }, []);

  React.useEffect(() => {
    let active = true;
    void (async () => {
      const res = await fetch("/api/class-recordings");
      const body = (await res.json()) as LibraryResponse;
      if (!active) return;
      if (!res.ok) {
        setError(body.error || "Could not load recordings");
        setCourses([]);
        return;
      }
      setCourses(body.courses ?? []);
    })();
    return () => {
      active = false;
    };
  }, []);

  const course = courses?.find((item) => item.code === courseCode) ?? null;
  const dateFolder = course?.dates.find((item) => item.date === date) ?? null;

  function openCourse(code: string) {
    setCourseCode(code);
    setDate(null);
  }

  async function play(object: string, name: string) {
    const res = await fetch(
      `/api/class-recordings/playback?object=${encodeURIComponent(object)}`,
    );
    const body = (await res.json()) as { url?: string; error?: string };
    if (!res.ok || !body.url) {
      toast.error(body.error || "Could not open the recording");
      return;
    }
    setVideo({ name, url: body.url });
  }

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 p-4 md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Class recordings</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Each course has its own folder. Open a date to play that class. The file name is the
            meeting title and the class date.
          </p>
        </div>
        {canManageAccess ? (
          <Button variant="outline" onClick={() => setAccessOpen(true)}>
            <Users className="mr-2 h-4 w-4" />
            Folder access
          </Button>
        ) : null}
      </div>

      {courses === null ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, index) => (
            <Skeleton key={index} className="h-28 rounded-lg" />
          ))}
        </div>
      ) : error ? (
        <p className="text-sm text-destructive">{error}</p>
      ) : dateFolder && course ? (
        <section className="flex flex-col gap-4">
          <div className="flex items-center gap-2 text-sm">
            <Button variant="ghost" size="sm" onClick={() => setDate(null)}>
              <ChevronLeft className="mr-1 h-4 w-4" />
              {course.code}
            </Button>
            <span className="text-muted-foreground">{formatDate(dateFolder.date)}</span>
          </div>
          <ul className="divide-y rounded-lg border">
            {dateFolder.files.map((file) => (
              <li key={file.object} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate font-medium">{file.name}</p>
                  <p className="text-xs text-muted-foreground">{formatSize(file.size)}</p>
                </div>
                <Button variant="outline" size="sm" onClick={() => play(file.object, file.name)}>
                  <Play className="mr-1 h-4 w-4" />
                  Play
                </Button>
              </li>
            ))}
          </ul>
        </section>
      ) : course ? (
        <section className="flex flex-col gap-4">
          <Button variant="ghost" size="sm" className="w-fit" onClick={() => setCourseCode(null)}>
            <ChevronLeft className="mr-1 h-4 w-4" />
            All courses
          </Button>
          <h2 className="text-xl font-semibold">{course.code}</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {course.dates.map((folder) => (
              <button
                key={folder.date}
                type="button"
                onClick={() => setDate(folder.date)}
                className="flex flex-col items-start rounded-lg border bg-card px-4 py-4 text-left hover:bg-accent"
              >
                <span className="font-medium">{formatDate(folder.date)}</span>
                <span className="mt-1 text-sm text-muted-foreground">
                  {folder.files.length} {folder.files.length === 1 ? "recording" : "recordings"}
                </span>
              </button>
            ))}
          </div>
        </section>
      ) : courses.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No course folders yet. Class recordings show up here as they finish copying into storage.
        </p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {courses.map((folder) => (
            <button
              key={folder.code}
              type="button"
              onClick={() => openCourse(folder.code)}
              className="flex flex-col items-start rounded-lg border bg-card px-4 py-4 text-left hover:bg-accent"
            >
              <Folder className="h-5 w-5 text-muted-foreground" />
              <span className="mt-3 text-lg font-semibold">{folder.code}</span>
              <span className="text-sm text-muted-foreground">
                {folder.fileCount} {folder.fileCount === 1 ? "recording" : "recordings"} · latest{" "}
                {formatDate(folder.latestDate)}
              </span>
            </button>
          ))}
        </div>
      )}

      <Dialog open={video !== null} onOpenChange={(open) => !open && setVideo(null)}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>{video?.name}</DialogTitle>
          </DialogHeader>
          {video ? (
            <video key={video.url} controls autoPlay className="max-h-[70vh] w-full rounded-md bg-black">
              <source src={video.url} type="video/mp4" />
            </video>
          ) : null}
        </DialogContent>
      </Dialog>

      {canManageAccess ? (
        <FolderAccessDialog
          open={accessOpen}
          courses={courses ?? []}
          onOpenChange={setAccessOpen}
          onSaved={load}
        />
      ) : null}
    </div>
  );
}

function FolderAccessDialog({
  open,
  courses,
  onOpenChange,
  onSaved,
}: {
  open: boolean;
  courses: RecordingCourseFolder[];
  onOpenChange: (open: boolean) => void;
  onSaved: () => Promise<void>;
}) {
  const { data: profiles } = useProfiles();
  const [grants, setGrants] = React.useState<Record<string, string[]>>({});
  const [profileId, setProfileId] = React.useState<string>("");
  const [selected, setSelected] = React.useState<string[]>([]);
  const [saving, setSaving] = React.useState(false);
  const [loadError, setLoadError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!open) return;
    let active = true;
    void (async () => {
      const res = await fetch("/api/class-recordings/access");
      const body = (await res.json()) as GrantsResponse;
      if (!active) return;
      if (!res.ok) {
        setLoadError(body.error || "Could not load folder access");
        return;
      }
      setLoadError(null);
      setGrants(body.grants ?? {});
    })();
    return () => {
      active = false;
    };
  }, [open]);

  React.useEffect(() => {
    setSelected(profileId ? (grants[profileId] ?? []) : []);
  }, [profileId, grants]);

  const people = (profiles ?? []).filter((profile) => profile.is_active);

  function toggle(code: string, checked: boolean) {
    setSelected((current) =>
      checked ? [...new Set([...current, code])] : current.filter((item) => item !== code),
    );
  }

  async function save() {
    if (!profileId) return;
    setSaving(true);
    const res = await fetch("/api/class-recordings/access", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ profileId, courseCodes: selected }),
    });
    const body = (await res.json()) as { error?: string };
    setSaving(false);
    if (!res.ok) {
      toast.error(body.error || "Could not save folder access");
      return;
    }
    toast.success("Folder access saved");
    setGrants((current) => ({ ...current, [profileId]: selected }));
    await onSaved();
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Folder access</DialogTitle>
          <DialogDescription>
            Choose a person, then tick every course folder they are allowed to view.
          </DialogDescription>
        </DialogHeader>
        {loadError ? <p className="text-sm text-destructive">{loadError}</p> : null}
        <Select value={profileId} onValueChange={setProfileId}>
          <SelectTrigger>
            <SelectValue placeholder="Choose a person" />
          </SelectTrigger>
          <SelectContent>
            {people.map((person) => (
              <SelectItem key={person.id} value={person.id}>
                {person.full_name || person.email}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="grid max-h-64 gap-2 overflow-y-auto">
          {courses.map((course) => (
            <label key={course.code} className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={selected.includes(course.code)}
                onCheckedChange={(checked) => toggle(course.code, checked === true)}
              />
              <span>{course.code}</span>
              <span className="text-muted-foreground">
                {course.fileCount} {course.fileCount === 1 ? "recording" : "recordings"}
              </span>
            </label>
          ))}
        </div>
        <DialogFooter>
          <Button onClick={save} disabled={!profileId || saving}>
            Save access
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function formatDate(iso: string): string {
  const [year, month, day] = iso.split("-").map(Number);
  if (!year || !month || !day) return iso;
  return new Intl.DateTimeFormat("en-SG", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${Math.round(bytes / (1024 * 1024))} MB`;
  return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
}

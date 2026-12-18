"use client";

import * as React from "react";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";

import { api, type Batch, type Course, type IdType } from "@/components/certificates/client";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { parseStudentLines } from "@/lib/certificates/parse-students";

interface AddResult {
  fullName: string;
  idNumber: string;
  ok: boolean;
  certificateNo?: string | null;
  note?: string;
  error?: string;
}

const ID_TYPES: { value: IdType; label: string }[] = [
  { value: "passport", label: "Passport" },
  { value: "nric", label: "NRIC" },
  { value: "fin", label: "FIN (work permit)" },
];

export function AddStudentsDialog({
  batch,
  course,
  open,
  onOpenChange,
  onAdded,
}: {
  batch: Batch;
  course: Course;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAdded: () => void;
}) {
  const [mode, setMode] = React.useState<"one" | "list">("one");
  const [fullName, setFullName] = React.useState("");
  const [nameOnCertificate, setNameOnCertificate] = React.useState("");
  const [idType, setIdType] = React.useState<IdType>("passport");
  const [idNumber, setIdNumber] = React.useState("");
  const [listText, setListText] = React.useState("");
  const [listType, setListType] = React.useState<IdType>("passport");
  const [results, setResults] = React.useState<AddResult[] | null>(null);

  React.useEffect(() => {
    if (open) {
      setFullName("");
      setNameOnCertificate("");
      setIdNumber("");
      setListText("");
      setResults(null);
    }
  }, [open]);

  const parsed = React.useMemo(() => parseStudentLines(listText, listType), [listText, listType]);

  const add = useMutation({
    mutationFn: (students: { fullName: string; nameOnCertificate?: string; idType: IdType; idNumber: string }[]) =>
      api<{ results: AddResult[] }>("/api/certificates/students", {
        method: "POST",
        body: JSON.stringify({ intakeId: batch.id, students }),
      }),
    onSuccess: ({ results: added }) => {
      const ok = added.filter((r) => r.ok).length;
      if (ok) toast.success(`Added ${ok} student${ok === 1 ? "" : "s"}; certificate numbers locked`);
      onAdded();
      if (added.every((r) => r.ok) && mode === "one") {
        setFullName("");
        setNameOnCertificate("");
        setIdNumber("");
      }
      setResults(added);
      if (mode === "list" && added.every((r) => r.ok)) setListText("");
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const previewId = idNumber.replace(/\s+/g, "").toUpperCase() || "ID";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            Add students to {course.code} batch {batch.code}
          </DialogTitle>
          <DialogDescription>
            The certificate number is generated and locked as soon as a student is added. Check the ID number first.
          </DialogDescription>
        </DialogHeader>

        <Tabs value={mode} onValueChange={(v) => { setMode(v as "one" | "list"); setResults(null); }}>
          <TabsList>
            <TabsTrigger value="one">One student</TabsTrigger>
            <TabsTrigger value="list">Paste a list</TabsTrigger>
          </TabsList>

          <TabsContent value="one">
            <form
              id="add-one"
              className="grid gap-4 pt-2"
              onSubmit={(event) => {
                event.preventDefault();
                add.mutate([{ fullName, nameOnCertificate, idType, idNumber }]);
              }}
            >
              <div className="grid gap-1.5">
                <Label htmlFor="student-name">Student name</Label>
                <Input id="student-name" value={fullName} onChange={(e) => setFullName(e.target.value)} required />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="student-cert-name">Name on certificate (if different)</Label>
                <Input
                  id="student-cert-name"
                  value={nameOnCertificate}
                  onChange={(e) => setNameOnCertificate(e.target.value)}
                  placeholder={fullName || "Same as student name"}
                />
              </div>
              <div className="grid grid-cols-[12rem_1fr] gap-3">
                <div className="grid gap-1.5">
                  <Label htmlFor="student-id-type">ID type</Label>
                  <Select value={idType} onValueChange={(v) => setIdType(v as IdType)}>
                    <SelectTrigger id="student-id-type">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {ID_TYPES.map((t) => (
                        <SelectItem key={t.value} value={t.value}>
                          {t.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="student-id">ID number</Label>
                  <Input
                    id="student-id"
                    className="font-mono uppercase"
                    value={idNumber}
                    onChange={(e) => setIdNumber(e.target.value)}
                    required
                  />
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                Number will look like{" "}
                <span className="font-mono">
                  {course.number_pattern
                    .replace("{COURSE}", course.code)
                    .replace(/\{BATCH\}|\{INTAKE\}/, batch.code)
                    .replace("{ID}", previewId)
                    .replace(/\{SEQ:(\d+)\}/, (_, w: string) => "N".repeat(Number(w)))}
                </span>
              </p>
            </form>
          </TabsContent>

          <TabsContent value="list">
            <div className="grid gap-3 pt-2">
              <div className="flex items-end gap-3">
                <div className="grid flex-1 gap-1.5">
                  <Label htmlFor="student-list">One student per line: name, ID number (and optionally the ID type)</Label>
                </div>
                <Select value={listType} onValueChange={(v) => setListType(v as IdType)}>
                  <SelectTrigger className="w-48" aria-label="Default ID type">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {ID_TYPES.map((t) => (
                      <SelectItem key={t.value} value={t.value}>
                        Default: {t.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <Textarea
                id="student-list"
                rows={8}
                className="font-mono text-sm"
                value={listText}
                onChange={(e) => setListText(e.target.value)}
                placeholder={"Tan Mei Ling, S1234567A, nric\nMaria Santos, P1234567\nRaj Kumar\tG7654321N\tfin"}
              />
              <p className="text-xs text-muted-foreground">
                You can paste straight from Excel. {parsed.students.length} ready
                {parsed.errors.length ? `, ${parsed.errors.length} with problems` : ""}.
              </p>
              {parsed.errors.length ? (
                <ul className="max-h-24 overflow-auto rounded-md border border-red-200 p-2 text-xs text-red-700 dark:border-red-900 dark:text-red-300">
                  {parsed.errors.map((e) => (
                    <li key={e.line}>
                      Line {e.line}: {e.error}
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          </TabsContent>
        </Tabs>

        {results ? (
          <ul className="max-h-48 overflow-auto rounded-md border p-2 text-sm">
            {results.map((r, i) => (
              <li key={i} className="flex flex-wrap gap-x-2 py-0.5">
                <span className="font-medium">{r.fullName || "—"}</span>
                {r.ok ? (
                  <span className="font-mono text-emerald-700 dark:text-emerald-400">{r.certificateNo}</span>
                ) : (
                  <span className="text-red-700 dark:text-red-400">{r.error}</span>
                )}
                {r.note ? <span className="text-amber-700 dark:text-amber-400">{r.note}</span> : null}
              </li>
            ))}
          </ul>
        ) : null}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>
          {mode === "one" ? (
            <Button type="submit" form="add-one" disabled={add.isPending}>
              {add.isPending ? "Adding…" : "Add student"}
            </Button>
          ) : (
            <Button
              disabled={add.isPending || parsed.students.length === 0 || parsed.errors.length > 0}
              onClick={() => add.mutate(parsed.students)}
            >
              {add.isPending ? "Adding…" : `Add ${parsed.students.length} students`}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

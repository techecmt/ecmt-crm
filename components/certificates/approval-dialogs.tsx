"use client";

import * as React from "react";

import type { RosterRow } from "@/components/certificates/client";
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
import { Textarea } from "@/components/ui/textarea";

/** An approver sends students back to be corrected, saying what is wrong. */
export function SendBackDialog({
  students,
  pending,
  onCancel,
  onSend,
}: {
  students: RosterRow[];
  pending: boolean;
  onCancel: () => void;
  onSend: (note: string) => void;
}) {
  const [note, setNote] = React.useState("");
  return (
    <Dialog open onOpenChange={(open) => !open && onCancel()}>
      <DialogContent className="grid-cols-[minmax(0,1fr)] sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            Send back {students.length === 1 ? students[0].full_name : `${students.length} students`}
          </DialogTitle>
          <DialogDescription>
            Their details unlock so they can be corrected and submitted again. They need a new approval after that.
          </DialogDescription>
        </DialogHeader>
        <form
          id="send-back"
          className="grid gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            if (note.trim()) onSend(note.trim());
          }}
        >
          <Label htmlFor="send-back-note">What needs fixing?</Label>
          <Textarea
            id="send-back-note"
            required
            rows={3}
            maxLength={500}
            value={note}
            placeholder="For example: the name does not match the work pass"
            onChange={(e) => setNote(e.target.value)}
          />
        </form>
        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="outline" onClick={onCancel}>
            Cancel
          </Button>
          <Button type="submit" form="send-back" disabled={pending || !note.trim()}>
            {pending ? "Sending back…" : "Send back"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function RenameDialog({
  student,
  pending,
  onCancel,
  onSave,
}: {
  student: RosterRow;
  pending: boolean;
  onCancel: () => void;
  onSave: (name: string) => void;
}) {
  const [name, setName] = React.useState(student.name_on_certificate || student.full_name);
  const clean = name.replace(/\s+/g, " ").trim();
  return (
    <Dialog open onOpenChange={(open) => !open && onCancel()}>
      <DialogContent className="grid-cols-[minmax(0,1fr)] sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Edit name</DialogTitle>
          <DialogDescription>
            The name prints on the certificate exactly as typed here. The ID cannot be changed because it is part of
            the certificate number: if it is wrong, mark this student as withdrawn and add them again.
          </DialogDescription>
        </DialogHeader>
        <form
          id="rename-student"
          className="grid gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            if (clean) onSave(clean);
          }}
        >
          <Label htmlFor="student-name">Name</Label>
          <Input
            id="student-name"
            required
            maxLength={120}
            autoComplete="off"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </form>
        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="outline" onClick={onCancel}>
            Cancel
          </Button>
          <Button type="submit" form="rename-student" disabled={pending || !clean}>
            {pending ? "Saving…" : "Save name"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

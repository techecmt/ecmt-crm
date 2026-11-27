import { NextResponse } from "next/server";

import { getCurrentProfile, hasModuleAccess } from "@/lib/auth";
import { grantsByProfile } from "@/lib/recordings/access";
import { listRecordingObjects } from "@/lib/recordings/gcs";
import { syncAndListNodes, type LibraryNode } from "@/lib/recordings/library-store";
import { previewNodesFromObjects } from "@/lib/recordings/tree";
import { isAdminRole } from "@/lib/types";

const SETUP_MESSAGE =
  "Folder changes and share links need the recording library tables. Run supabase/migrations/20261127000300_add_recording_library.sql in the Supabase SQL editor.";

export async function GET() {
  const profile = await getCurrentProfile();
  if (!profile) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasModuleAccess(profile, "class_recordings")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    let nodes = await syncAndListNodes();
    let databaseReady = true;
    if (!isAdminRole(profile.role)) {
      const grants = await grantsByProfile();
      const allowed = new Set(grants.get(profile.id) ?? []);
      nodes = nodes.filter((node) => {
        const code = rootSourceCode(node.id, nodes);
        return code ? allowed.has(code) : false;
      });
    }
    return NextResponse.json({ databaseReady, nodes: present(nodes) });
  } catch (error) {
    if (!missingLibrary(error)) {
      const message = error instanceof Error ? error.message : "Could not load recordings";
      return NextResponse.json({ error: message }, { status: 500 });
    }
    try {
      const nodes = previewNodesFromObjects(await listRecordingObjects());
      return NextResponse.json({
        databaseReady: false,
        notice: SETUP_MESSAGE,
        nodes: present(nodes),
      });
    } catch (listError) {
      const message = listError instanceof Error ? listError.message : "Could not load recordings";
      return NextResponse.json({ error: message }, { status: 500 });
    }
  }
}

function present(nodes: LibraryNode[]) {
  return nodes.map((node) => ({
    id: node.id,
    parentId: node.parentId,
    kind: node.kind,
    name: node.name,
    size: node.size,
    sourceCode: node.sourceCode,
  }));
}

function missingLibrary(error: unknown): boolean {
  const message = error instanceof Error ? error.message : "";
  return message.includes("recording_nodes") || message.includes("schema cache");
}

function rootSourceCode(id: string, nodes: LibraryNode[]): string | null {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  let current = byId.get(id);
  let code: string | null = null;
  const seen = new Set<string>();
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    if (current.sourceCode) code = current.sourceCode;
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  return code;
}

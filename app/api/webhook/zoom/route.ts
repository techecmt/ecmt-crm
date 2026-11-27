import { NextRequest, NextResponse } from "next/server";
import {
  RECORDINGS_BUCKET,
  classRecordingObjectPaths,
} from "@/lib/recordings/object-path";
import {
  readZoomEvent,
  verifyZoomWebhookSignature,
  zoomUrlValidationResponse,
} from "@/lib/recordings/zoom-webhook";
import { createAdminClient } from "@/lib/supabase/admin";

export async function POST(request: NextRequest) {
  const secret = process.env.ZOOM_WEBHOOK_SECRET_TOKEN;
  if (!secret) {
    console.error("[Zoom] ZOOM_WEBHOOK_SECRET_TOKEN is not configured");
    return NextResponse.json({ error: "not configured" }, { status: 500 });
  }

  const rawBody = await request.text();
  const valid = verifyZoomWebhookSignature({
    secret,
    rawBody,
    signature: request.headers.get("x-zm-signature"),
    timestamp: request.headers.get("x-zm-request-timestamp"),
  });
  if (!valid) {
    return NextResponse.json({ error: "invalid signature" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "invalid json" }, { status: 400 });
  }

  const event = readZoomEvent(body);
  if (!event) {
    return NextResponse.json({ error: "invalid event" }, { status: 400 });
  }

  if (event.event === "endpoint.url_validation" && event.plainToken) {
    return NextResponse.json(zoomUrlValidationResponse(event.plainToken, secret));
  }

  if (event.event !== "recording.completed") {
    return NextResponse.json({ status: "ignored" });
  }

  const supabase = createAdminClient();
  const { error: eventError } = await supabase.from("zoom_webhook_events").insert({
    event_type: event.event,
    event_ts: event.eventTs,
    zoom_meeting_uuid: event.meetingUuid,
    payload: body,
  });
  if (eventError) {
    console.error("[Zoom] Failed to store webhook event:", eventError.message);
    return NextResponse.json({ error: "store failed" }, { status: 500 });
  }

  if (event.files.length === 0) {
    return NextResponse.json({ status: "received", recordings: 0 });
  }

  const objectPaths = classRecordingObjectPaths(
    event.files.map((file) => ({
      recordingFileId: file.recordingFileId,
      recordingStart: file.recordingStart,
      meetingId: file.meetingId,
      topic: file.topic,
      recordingType: file.recordingType,
    })),
  );
  const rows = event.files.map((file) => ({
    zoom_meeting_uuid: file.meetingUuid,
    zoom_meeting_id: file.meetingId,
    zoom_recording_file_id: file.recordingFileId,
    zoom_host_id: file.hostId,
    zoom_host_email: file.hostEmail,
    zoom_topic: file.topic,
    zoom_recording_type: file.recordingType,
    zoom_file_size_bytes: file.fileSizeBytes,
    recording_start: file.recordingStart,
    recording_end: file.recordingEnd,
    duration_seconds: file.durationSeconds,
    status: "pending",
    gcs_bucket: RECORDINGS_BUCKET,
    gcs_object: objectPaths.get(file.recordingFileId),
  }));

  const { error: recordingError } = await supabase
    .from("class_recordings")
    .upsert(rows, {
      onConflict: "zoom_recording_file_id",
      ignoreDuplicates: true,
    });
  if (recordingError) {
    console.error("[Zoom] Failed to queue recordings:", recordingError.message);
    return NextResponse.json({ error: "queue failed" }, { status: 500 });
  }

  return NextResponse.json({ status: "received", recordings: rows.length });
}

import { expect, test } from "bun:test";
import { cloudSyncPushStopped, shouldScheduleCloudSyncContinuation } from "@src/services/cloud-sync-continuation";

test("cloud sync continuation only follows a successful bounded upload", () => {
  expect(shouldScheduleCloudSyncContinuation({ remaining: 1 })).toBe(true);
  expect(shouldScheduleCloudSyncContinuation({ remaining: 1, reason: "network-error" })).toBe(false);
  expect(shouldScheduleCloudSyncContinuation({ remaining: 1, reason: "missing-token" })).toBe(false);
  expect(shouldScheduleCloudSyncContinuation({ remaining: 0 })).toBe(false);
  expect(shouldScheduleCloudSyncContinuation({ pull: { hasMore: true } })).toBe(false);
});

test("a record the server refused does not stop the rest of a full sync", () => {
  const refused = { reason: "unresolved", refusedRefs: [{ collection: "items", id: "a" }] };
  expect(cloudSyncPushStopped(refused)).toBe(false);
});

test("a push that could not finish does stop a full sync", () => {
  for (const reason of ["http-error", "network-error", "invalid-auth", "missing-token", "unresolved"]) {
    expect(cloudSyncPushStopped({ reason })).toBe(true);
  }
  expect(cloudSyncPushStopped({ reason: "empty" })).toBe(false);
  expect(cloudSyncPushStopped({})).toBe(false);
});

test("a refused record does not end the upload of what is still queued", () => {
  expect(shouldScheduleCloudSyncContinuation({ remaining: 5, reason: "unresolved", refusedRefs: [{ collection: "items", id: "a" }] })).toBe(true);
  expect(shouldScheduleCloudSyncContinuation({ remaining: 0, reason: "unresolved", refusedRefs: [{ collection: "items", id: "a" }] })).toBe(false);
  expect(shouldScheduleCloudSyncContinuation({ remaining: 5, reason: "unresolved" })).toBe(false);
});

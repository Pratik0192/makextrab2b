import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { normalizeHrmsProfilePhoto } from "./profile-photo.ts";

test("normalizes valid JPEG, PNG, and WebP images to metadata-free JPEG", async () => {
  for (const format of ["jpeg", "png", "webp"]) {
    const source = await sharp({ create: { width: 96, height: 64, channels: 3, background: "#884455" } }).toFormat(format).toBuffer();
    const normalized = await normalizeHrmsProfilePhoto(source);
    const metadata = await sharp(normalized).metadata();
    assert.equal(metadata.format, "jpeg");
    assert.equal(metadata.width, 96);
    assert.equal(metadata.height, 64);
    assert.equal(metadata.orientation, undefined);
  }
});

test("applies EXIF orientation before re-encoding", async () => {
  const source = await sharp({ create: { width: 80, height: 40, channels: 3, background: "#884455" } }).jpeg().withMetadata({ orientation: 6 }).toBuffer();
  const normalized = await normalizeHrmsProfilePhoto(source);
  const metadata = await sharp(normalized).metadata();
  assert.equal(metadata.width, 40);
  assert.equal(metadata.height, 80);
  assert.equal(metadata.orientation, undefined);
});

test("rejects malformed, truncated, and oversized photo data", async () => {
  await assert.rejects(normalizeHrmsProfilePhoto(Buffer.from("not an image")), /incomplete or invalid/);
  const valid = await sharp({ create: { width: 30, height: 30, channels: 3, background: "#123456" } }).jpeg().toBuffer();
  await assert.rejects(normalizeHrmsProfilePhoto(valid.subarray(0, valid.length - 20)), /incomplete or invalid/);
  await assert.rejects(normalizeHrmsProfilePhoto(Buffer.alloc(10 * 1024 * 1024 + 1)), /up to 10 MB/);
});

import assert from "node:assert/strict";
import test from "node:test";
import { inferInvitationChannel } from "./invitation.ts";

test("infers email when an email address is entered with phone selected", () => {
  assert.equal(inferInvitationChannel("  person@example.com  ", "phone"), "email");
});

test("infers phone when a Rwandan number is entered with email selected", () => {
  assert.equal(inferInvitationChannel("+250 788 123 456", "email"), "phone");
});

test("keeps the selected channel when the input does not match either format", () => {
  assert.equal(inferInvitationChannel("not an address", "phone"), "phone");
});

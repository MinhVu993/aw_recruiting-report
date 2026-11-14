import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeRole,
  parseAppRole,
  isPathAllowed,
  getDefaultRedirectForRole,
} from "../src/lib/permissions";
import {
  buildUserSessionFromPayload,
  isDifferentUserIdentity,
} from "../src/lib/session-storage";
import { validateSessionToken } from "../src/lib/auth";

test("normalizeRole and parseAppRole resolve admin, review, and user accurately", () => {
  assert.equal(normalizeRole("ADMIN"), "admin");
  assert.equal(normalizeRole("hr"), "admin");
  assert.equal(normalizeRole("reviewer"), "review");
  assert.equal(normalizeRole(null), "user");

  const rolesJson = JSON.stringify([
    { app: "epm", role: "admin" },
    { app: "aw-recruiting-report", role: "review" },
  ]);
  assert.equal(parseAppRole(rolesJson), "review");
  assert.equal(parseAppRole([{ app: "recruiting-report", role: "admin" }]), "admin");
  assert.equal(parseAppRole([], "admin"), "admin");
});

test("isPathAllowed restricts /deptcontrol to admin only and allows /intern", () => {
  assert.equal(isPathAllowed("admin", "/deptcontrol"), true);
  assert.equal(isPathAllowed("admin", "/intern"), true);
  assert.equal(isPathAllowed("review", "/deptcontrol"), false);
  assert.equal(isPathAllowed("review", "/intern"), true);
  assert.equal(isPathAllowed("user", "/candidates"), true);
  assert.equal(getDefaultRedirectForRole("user"), "/candidates");
});

test("buildUserSessionFromPayload and isDifferentUserIdentity handle Portal payloads", () => {
  const user = buildUserSessionFromPayload(
    {
      empno: "038146",
      username: "vu.huynh",
      name: "Vu Huynh",
      dept_no: "TIT00302",
      high_dept: "TIT003",
      limit_role: JSON.stringify([{ app: "aw-recruiting-report", role: "admin" }]),
    },
    "tok-123"
  );

  assert.equal(user.empno, "038146");
  assert.equal(user.dept, "TIT00302");
  assert.equal(user.role, "admin");
  assert.equal(user.sessionToken, "tok-123");

  assert.equal(isDifferentUserIdentity({ empno: "038146" }, user), false);
  assert.equal(isDifferentUserIdentity({ empno: "999999" }, user), true);
});

test("validateSessionToken returns mock admin user for dev-mock-token", async () => {
  const devUser = await validateSessionToken("dev-mock-token");
  assert.ok(devUser);
  assert.equal(devUser.empno, "DEV_ADMIN");
  assert.equal(devUser.role, "admin");
});

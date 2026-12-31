import test from "node:test";
import assert from "node:assert/strict";
import { isWarehouseOrdersUserUuid, salesExecutiveOrderAccessScope } from "./warehouse-orders-authorization.ts";

test("sales executive UUID parameters are validated and explicitly cast in every raw SQL comparison", () => {
  const id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  assert.equal(isWarehouseOrdersUserUuid(id), true);
  const scope = salesExecutiveOrderAccessScope(id);
  assert.equal((scope.text.match(/::uuid/g) ?? []).length, 3);
  assert.deepEqual(scope.values, [id, id, id]);
});

test("invalid user identifiers cannot reach UUID casts", () => {
  assert.equal(isWarehouseOrdersUserUuid("not-a-uuid"), false);
  assert.throws(() => salesExecutiveOrderAccessScope("not-a-uuid"));
});


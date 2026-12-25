const { test } = require("node:test");
const assert = require("node:assert/strict");
const { canUseName, resolvePublicId, publicIdFor, withPublicId } = require("../identity");

test("reserved username cannot be claimed by guests or other accounts", () => {
  for (const name of ["SVQPRO", "svqpro", " SvQpRo ", "ＳＶＱＰＲＯ", "AQ-SVQPRO", "SVQPRO1", "1SVQPRO", "XSVQPROX", "svqpro99", "SVQPRO_admin", "aq-svqpro99", "SVQ-PRO", "S V Q P R O", "S.V.Q.P.R.O", "SVQPRÓ"]) {
    assert.equal(canUseName(name, undefined), false);
    assert.equal(canUseName(name, "AQ-1234ABCD"), false);
    assert.equal(canUseName(name, "AQ-0B4A5585"), true);
  }
  for (const name of ["OtherPlayer", "SVQ", "PRO", "SVQplayer", "SVAQPRO"]) assert.equal(canUseName(name, undefined), true);
});

test("special ID resolves to the existing owner without changing internal identity", () => {
  assert.equal(resolvePublicId(" aq-svqpro "), "AQ-0B4A5585");
  assert.equal(resolvePublicId("aq-0b4a5585"), "AQ-0B4A5585");
  assert.equal(publicIdFor("AQ-1234ABCD"), "AQ-1234ABCD");
  const profile = { id: "AQ-0B4A5585", name: "SVQPRO", xp: 100 };
  assert.deepEqual(withPublicId(profile), { ...profile, publicId: "AQ-SVQPRO" });
  assert.equal(withPublicId(null), null);
});

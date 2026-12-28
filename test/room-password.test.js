const {test} = require("node:test");
const assert = require("node:assert/strict");
const {normalize,seal,matches,createLimiter} = require("../room-password");

test("Private room passwords accept exactly four ASCII letters or digits", () => {
  for (const raw of ["", "abc", "abcde", "ab c", "AB١٢", "ＡＢ１２", "A1B2\n", null, 1234, ["A1B2"]]) assert.equal(normalize(raw),null);
  for (const raw of ["1234","AbCd","a1b2"]) assert.equal(normalize(raw),raw.toUpperCase());
});
test("Room password storage uses random salts and rejects incorrect passwords", () => {
  const a=seal("a1b2"), b=seal("A1B2");
  assert.notEqual(a.salt,b.salt);assert.notEqual(a.hash,b.hash);
  assert.equal(matches(a,"A1b2"),true);
  assert.equal(matches(a,"0000"),false);
  assert.equal(matches(a,"A1B2\n"),false);
  assert.equal(matches({salt:"x",hash:"abc"},"A1B2"),false);
});
test("Password guessing is throttled across accounts and rooms and expires", () => {
  let time=0;
  const limit=createLimiter({now:()=>time,windowMs:100,accountLimit:2,roomLimit:3});
  limit.fail("a","room1");limit.fail("a","room2");
  assert.equal(limit.blocked("a","room3"),true);
  assert.equal(limit.blocked("b","room1"),false);
  limit.fail("b","room1");limit.fail("c","room1");
  assert.equal(limit.blocked("d","room1"),true);
  time=100;
  assert.equal(limit.blocked("a","room1"),false);
});

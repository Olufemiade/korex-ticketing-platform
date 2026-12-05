import test from "node:test";
import assert from "node:assert/strict";
import { calculateRefund, signTicket, verifyTicket, validatePositiveInt } from "../src/domain.js";

test("refund is full at least seven days before event",()=>{
  const now=Date.now(); assert.equal(calculateRefund(10000,new Date(now+8*86400000).toISOString(),now),10000);
});
test("refund is half between 48 hours and seven days",()=>{
  const now=Date.now(); assert.equal(calculateRefund(10000,new Date(now+72*3600000).toISOString(),now),5000);
});
test("refund is zero within 48 hours",()=>{
  const now=Date.now(); assert.equal(calculateRefund(10000,new Date(now+24*3600000).toISOString(),now),0);
});
test("signed ticket validates and tampering is rejected",()=>{
  const token=signTicket("booking-123","test-secret");
  assert.equal(verifyTicket(token,"test-secret"),"booking-123");
  assert.equal(verifyTicket(token+"x","test-secret"),null);
});
test("quantity validation rejects zero",()=>{
  assert.throws(()=>validatePositiveInt(0,"Quantity"),/whole number/);
});

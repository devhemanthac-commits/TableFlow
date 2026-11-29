import { describe, expect, it } from "vitest";
import {validateDraft} from "../src/ai";
const menu = [{id:"chai",name:"Masala chai",modifiers:["No sugar"]}];
const line = {phrase:"दो चाय",menuItemId:"chai",quantity:2,modifications:[]};
describe("AI draft review",()=>{
  it("retains omitted dictation for review",()=>{
    expect(validateDraft("दो चाय, एक लस्सी",{lines:[line]},menu)).toEqual({
      items:[{menuItemId:"chai",quantity:2,modifications:[]}],unmatched:[", एक लस्सी"]
    });
  });
  it("marks unavailable items and unsupported modifiers for clarification",()=>{
    for (const change of [{menuItemId:"unknown"},{modifications:["Unsupported"]}]) {
      expect(validateDraft(line.phrase,{lines:[{...line,...change}]},menu)).toEqual({items:[],unmatched:[line.phrase]});
    }
  });
  it("rejects ungrounded quotations and fields outside the order schema",()=>{
    for (const change of [{quantity:0},{price:0},{phrase:"not present"}]) {
      expect(()=>validateDraft(line.phrase,{lines:[{...line,...change}]},menu)).toThrow();
    }
  });
});

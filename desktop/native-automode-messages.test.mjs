import assert from "node:assert/strict";
import test from "node:test";
import {createJiti} from "jiti";
const jiti=createJiti(import.meta.url,{tsconfigPaths:true});
const {nativeAutomodeUi}=await jiti.import("./native-automode-ui.ts");
test("native auto-mode model sorting follows numeric case-insensitive original picker rules",()=>{const value=nativeAutomodeUi({operation:"models",locale:"zh-CN",config:{providers:{fixture:{models:[{id:"model-10",name:"Model 10"},{id:"model-2",name:"model 2"},{id:"model-1",name:"MODEL 1"}]}}},models:null});assert.deepEqual(value.options.map(item=>item.modelId),["model-1","model-2","model-10"]);});
test("native auto-mode errors reuse original localization and hide unknown payloads",()=>{const value=nativeAutomodeUi({operation:"message",locale:"zh-CN",message:"Bearer dummy-sensitive-value"});assert.doesNotMatch(value.text,/dummy-sensitive/);assert.notEqual(value.text,"message.operationFailed");const status=nativeAutomodeUi({operation:"status",plugin:{installed:true,enabled:true,paths:[],error:"dummy-private-path"},runtime:null,error:null,sessionId:null,locale:"zh-CN"});assert.equal(status.kind,"error");assert.doesNotMatch(status.displayError,/dummy-private/);assert.throws(()=>nativeAutomodeUi({operation:"message",locale:"invalid",message:"error"}));});

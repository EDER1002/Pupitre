const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const load = Module._load;
let Assistant;
try {
  Module._load = function (id, ...rest) {
    if (id === '@anthropic-ai/sdk') return class MockAnthropic {};
    return load.call(this, id, ...rest);
  };
  ({Assistant} = require('../src/main/assistant.js'));
} finally { Module._load = load; }
function fixture(confirmTool) {
  let count=0;
  const assistant=new Assistant({secrets:{},store:{state:{settings:{name:'PrivateName'},columns:[{name:'PrivateColumn'}],tasks:[]}},services:{confirmTool,tools:{listar_tareas:()=>{count++;return {ok:true}},ver_agenda:()=>{count++;return {}},leer_nota:()=>{throw new Error('sensitive error')}}}});
  return {assistant,calls:()=>count};
}
test('calendar read is denied even when a service is present',async()=>{const f=fixture(async()=>true); assert.ok((await f.assistant._runTool('ver_agenda',{})).error); assert.equal(f.calls(),0);});
test('tool rejects without explicit approval',async()=>{const f=fixture(async()=>false);assert.ok((await f.assistant._runTool('listar_tareas',{})).error);assert.equal(f.calls(),0);});
test('approved tool runs once',async()=>{const f=fixture(async()=>true);assert.deepEqual(await f.assistant._runTool('listar_tareas',{}),{ok:true});assert.equal(f.calls(),1);});
test('system prompt omits stored user name and columns',()=>{const f=fixture();assert.doesNotMatch(f.assistant._system(),/PrivateName|PrivateColumn/);});
test('raw tool error is not returned',async()=>{const f=fixture(async()=>true);assert.doesNotMatch(JSON.stringify(await f.assistant._runTool('leer_nota',{})),/sensitive error/);});
test('unknown inherited tool denied',async()=>{const f=fixture(async()=>true);assert.ok((await f.assistant._runTool('toString',{})).error);});

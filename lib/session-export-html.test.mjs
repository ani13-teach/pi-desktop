import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import test from 'node:test';
import {createJiti} from 'jiti';
const {patchExportHtml}=await createJiti(import.meta.url,{tsconfigPaths:true}).import('./session-export-html.ts');
const legacy=`        function sortChildren(node) {
          node.children.sort((a, b) =>
            new Date(a.entry.timestamp).getTime() - new Date(b.entry.timestamp).getTime()
          );
          node.children.forEach(sortChildren);
        }
          function mapNodes(node) {
            treeNodeMap.set(node.entry.id, node);
            node.children.forEach(mapNodes);
          }
          tree.forEach(mapNodes);
        function markActive(node) {
          let has = activePathIds.has(node.entry.id);
          for (const child of node.children) {
            if (markActive(child)) has = true;
          }
          containsActive.set(node, has);
          return has;
        }`;
const current=await readFile(new URL('../node_modules/@earendil-works/pi-coding-agent/dist/core/export-html/template.js',import.meta.url),'utf8');
test('current SDK already-iterative export remains byte-for-byte apart from CRLF',()=>{assert.equal(patchExportHtml(current),current);assert.equal(patchExportHtml(current.replace(/\n/g,'\r\n')),current);});
test('legacy export patches all three recursive helpers and handles deep chains',()=>{const output=patchExportHtml(legacy.replace(/\n/g,'\r\n'));assert.ok(!output.includes('forEach(mapNodes)'));const treeNodeMap=new Map(),containsActive=new Map(),activePathIds=new Set(['17999']);let root={entry:{id:'0',timestamp:'2026-01-01'},children:[]},node=root;for(let index=1;index<18000;index++){const child={entry:{id:String(index),timestamp:'2026-01-01'},children:[]};node.children.push(child);node=child;}vm.runInNewContext(output+'\nsortChildren(tree[0]);markActive(tree[0]);',{tree:[root],treeNodeMap,containsActive,activePathIds},{timeout:5000});assert.equal(treeNodeMap.size,18000);assert.equal(containsActive.get(root),true);assert.equal(containsActive.get(node),true);});
test('legacy traversal preserves chronological siblings and active subtree marks',()=>{const early={entry:{id:'early',timestamp:'2026-01-01'},children:[]},late={entry:{id:'late',timestamp:'2026-02-01'},children:[]},root={entry:{id:'root'},children:[late,early]},treeNodeMap=new Map(),containsActive=new Map();vm.runInNewContext(patchExportHtml(legacy)+'\nsortChildren(tree[0]);markActive(tree[0]);',{tree:[root],treeNodeMap,containsActive,activePathIds:new Set(['early'])});assert.deepEqual(root.children,[early,late]);assert.equal(containsActive.get(root),true);assert.equal(containsActive.get(late),false);});
test('unknown mixed duplicated or incomplete SDK templates still fail visibly',()=>{for(const input of ['',legacy+legacy,current.replace('const pending = [...roots]','const pending = [changed]'),current+'\nfunction sortChildren(node) {}',legacy.replace('node.children.forEach(mapNodes);','node.children.forEach(changed);')])assert.throws(()=>patchExportHtml(input),/Failed to patch exported HTML/);});

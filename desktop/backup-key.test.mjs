import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {createCipheriv,createDecipheriv,randomBytes} from 'node:crypto';
import {build} from 'esbuild';
const bundled=await build({entryPoints:['desktop/backup-key.ts'],bundle:true,platform:'node',format:'esm',write:false,logLevel:'silent'});
const {getCheckpointPassword}=await import('data:text/javascript;base64,'+Buffer.from(bundled.outputFiles[0].text).toString('base64'));
function storage(){const key=randomBytes(32);return {isEncryptionAvailable:()=>true,getSelectedStorageBackend:()=> 'test-protected-storage',encryptString(value){const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv),data=Buffer.concat([cipher.update(value,'utf8'),cipher.final()]);return Buffer.concat([iv,cipher.getAuthTag(),data]);},decryptString(data){const decipher=createDecipheriv('aes-256-gcm',key,data.subarray(0,12));decipher.setAuthTag(data.subarray(12,28));return decipher.update(data.subarray(28),'binary','utf8')+decipher.final('utf8');}};}
async function fixture(t){const base=await fs.mkdtemp(path.join(os.tmpdir(),'pi-backup-key-'));t.after(()=>fs.rm(base,{recursive:true,force:true}));return path.join(base,'backup-key.bin');}
test('device password is random, encrypted at rest and survives repeated reads',async t=>{const file=await fixture(t),safe=storage(),password=await getCheckpointPassword(file,safe);assert.match(password,/^[A-Za-z0-9+/]{43}=$/);assert.equal(await getCheckpointPassword(file,safe),password);assert.ok(!(await fs.readFile(file)).includes(Buffer.from(password)));});
test('missing protected storage never creates a plaintext fallback',async t=>{const file=await fixture(t),safe=storage();safe.isEncryptionAvailable=()=>false;await assert.rejects(getCheckpointPassword(file,safe),/安全存储/);await assert.rejects(fs.stat(file),/ENOENT/);});
test('Linux basic_text backend is rejected',async t=>{const file=await fixture(t),safe=storage();safe.getSelectedStorageBackend=()=> 'basic_text';await assert.rejects(getCheckpointPassword(file,safe),/安全存储/);await assert.rejects(fs.stat(file),/ENOENT/);});
test('wrong machine storage and corrupted encrypted keys are not silently regenerated',async t=>{const file=await fixture(t),safe=storage();await getCheckpointPassword(file,safe);const original=await fs.readFile(file);await assert.rejects(getCheckpointPassword(file,storage()));assert.deepEqual(await fs.readFile(file),original);await fs.writeFile(file,'damaged');await assert.rejects(getCheckpointPassword(file,safe));assert.equal(await fs.readFile(file,'utf8'),'damaged');});

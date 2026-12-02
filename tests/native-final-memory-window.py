import argparse
import ctypes
import ctypes.wintypes as wt
import hashlib
import http.server
import importlib.util
import json
import os
from pathlib import Path
import statistics
import shutil
import subprocess
import tempfile
import threading
import time

ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('final_memory_helpers',ROOT/'tests/native-memory-compare.py')
helpers=importlib.util.module_from_spec(spec);spec.loader.exec_module(helpers)


class Model(helpers.MockModel):
    gate=threading.Event()
    started=0
    lock=threading.Lock()
    def do_POST(self):
        body=json.loads(self.rfile.read(int(self.headers.get('Content-Length','0'))))
        with type(self).lock:type(self).started+=1
        self.send_response(200);self.send_header('Content-Type','text/event-stream');self.end_headers()
        def send(text,reason=None):
            chunk={'id':'final-memory','object':'chat.completion.chunk','created':int(time.time()),'model':body['model'],'choices':[{'index':0,'delta':{'content':text} if text else {},'finish_reason':reason}]}
            self.wfile.write(('data: '+json.dumps(chunk)+'\n\n').encode());self.wfile.flush()
        send(helpers.ANSWER)
        if not type(self).gate.wait(120):raise RuntimeError('Generation sample was not released')
        send('', 'stop');self.wfile.write(b'data: [DONE]\n\n');self.wfile.flush()


def wait(condition,timeout=35):
    end=time.monotonic()+timeout
    while time.monotonic()<end:
        if condition():return
        time.sleep(.1)
    raise RuntimeError('Final memory scenario did not reach expected state')


def mark(process,log,name):
    wait(lambda:('[rune-script-mark] '+name in log.read_text(encoding='utf8') or 'name='+name in log.read_text(encoding='utf8') or name in log.read_text(encoding='utf8')),timeout=40)
    text=log.read_text(encoding='utf8');assert 'rune-script-error' not in text,text
    assert process.poll() is None


def sample_complete(pids,samples=9):
    for attempt in range(3):
        try:return helpers.sample(pids,samples=samples)
        except RuntimeError as error:
            if "Missing process metrics:" not in str(error) or attempt==2:raise
            print(json.dumps({"event":"process-tree-sample-retry","attempt":attempt+1}),flush=True);time.sleep(.5)

def tree_handles(rows):
    kernel=ctypes.WinDLL('kernel32',use_last_error=True);kernel.OpenProcess.argtypes=[wt.DWORD,wt.BOOL,wt.DWORD];kernel.OpenProcess.restype=wt.HANDLE
    result=[]
    for pid in sorted({int(detail['pid']) for row in rows for detail in row['detail']}):
        handle=kernel.OpenProcess(0x100000,False,pid)
        if handle:result.append((pid,handle))
    return result


def assert_released(handles):
    kernel=ctypes.WinDLL('kernel32',use_last_error=True);kernel.WaitForSingleObject.argtypes=[wt.HANDLE,wt.DWORD];kernel.CloseHandle.argtypes=[wt.HANDLE]
    try:
        wait(lambda:all(kernel.WaitForSingleObject(handle,0)==0 for _,handle in handles),timeout=30)
    finally:
        for _,handle in handles:kernel.CloseHandle(handle)


def run(binary,scenario,size,output,port):
    from PIL import Image
    work=Path(tempfile.mkdtemp(prefix='pi-native-final-memory-'));project=work/'project';project.mkdir()
    image=project/'preview.png';Image.new('RGB',(640,320),'#2866d5').save(image)
    native_agent,electron_agent=work/'native-agent',work/'electron-agent'
    sessions=[helpers.fixture(agent,project,port,history=scenario=='history') for agent in [native_agent,electron_agent]]
    for agent in [native_agent,electron_agent]:(agent/'native-ui.json').write_text(json.dumps({'version':1,'theme':'light','locale':'zh-CN'}),encoding='utf8')
    base=dict(os.environ)
    for key in list(base):
        if key.upper().startswith(('PI_','XDG_','WEBVIEW2_')) or any(word in key.upper() for word in ['API_KEY','TOKEN','SECRET','PASSWORD','CREDENTIAL','ELECTRON_RUN_AS_NODE']):base.pop(key,None)
    base.pop('NODE_OPTIONS',None);base.pop('NODE_PATH',None)
    base.update(PI_OFFLINE='1',PI_TELEMETRY='0',PI_NATIVE_CWD=str(project),PI_NATIVE_THEME='light',PI_NATIVE_LOCALE='zh-CN',PI_COMPARE_THEME='light',NO_PROXY='127.0.0.1,localhost',no_proxy='127.0.0.1,localhost')
    environments=[]
    for label,agent,session in zip(['native','electron'],[native_agent,electron_agent],sessions):
        home=work/(label+'-home');(home/'local').mkdir(parents=True);(home/'roaming').mkdir()
        env=dict(base,HOME=str(home),USERPROFILE=str(home),APPDATA=str(home/'roaming'),LOCALAPPDATA=str(home/'local'),PI_CODING_AGENT_DIR=str(agent))
        if session:env['PI_NATIVE_SESSION']=session
        environments.append(env)
    events=[]
    if scenario=='generating':events=[{'t':8,'type':'tap','key':'composer'},{'t':8.2,'paste':helpers.PROMPT},{'t':9,'type':'tap','key':'send'}]
    elif scenario=='terminal':events=[{'t':7,'type':'tap','key':'open-terminal'}]
    elif scenario=='preview':events=[{'t':7,'type':'tap','key':str(project)+'/preview.png'}]
    events.append({'t':13,'type':'mark','name':'ready-'+scenario})
    if scenario in ['terminal','preview']:events.extend([{'t':65,'type':'tap','key':'close-terminal-0' if scenario=='terminal' else 'hide-workspace'},{'t':71,'type':'mark','name':'released-'+scenario}])
    script=work/'actions.json';script.write_text(json.dumps({'events':events}),encoding='utf8')
    log=output/(scenario+'-native.log');electron=None;native=None;handles=[];rows=[]
    Model.started=0;Model.gate.clear()
    with log.open('w',encoding='utf8') as handle:
        try:
            native=subprocess.Popen([str(binary),'--size',size,'--window-script',str(script)],cwd=project,env=environments[0],stdout=handle,stderr=subprocess.STDOUT)
            electron=helpers.Electron(environments[1],work);width,height=map(int,size.split('x'));electron.command('resize',width=width,height=height)
            mark(native,log,'ready-'+scenario)
            if scenario=='history':assert 'Memory comparison history' in electron.command('status')['text']
            if scenario=='generating':electron.command('prompt',message=helpers.PROMPT);wait(lambda:Model.started==2);electron.command('agent-running')
            elif scenario=='terminal':electron.command('terminal-open')
            elif scenario=='preview':electron.command('file-open',path=str(image))
            time.sleep(2);rows=sample_complete([native.pid,electron.process.pid])
            native_rows=[row for row in rows if row['root']==native.pid]
            for row in native_rows:
                names=[detail['name'].casefold() for detail in row['detail']]
                assert any(name.split('#')[0]=='node' for name in names),row
                assert (any('msedgewebview2' in name for name in names))==(scenario=='preview'),row
                if scenario=='terminal':assert any('powershell' in name or 'pwsh' in name or name.split('#')[0]=='cmd' for name in names),row
            if scenario=='generating':assert not Model.gate.is_set() and Model.started==2
            helpers.capture_native(native,output/(scenario+'-native.png'));electron.command('capture',path=str(output/(scenario+'-electron.png')))
            medians={pid:statistics.median(row['privateWorkingSet'] for row in rows if row['root']==pid) for pid in [native.pid,electron.process.pid]}
            new,old=medians[native.pid],medians[electron.process.pid]
            result={'scenario':scenario,'size':size,'nativeMiB':new/helpers.MIB,'electronMiB':old/helpers.MIB,'savedMiB':(old-new)/helpers.MIB,'savedPercent':100*(old-new)/old,'samples':rows,'workspace':str(work)}
            if scenario=='generating':
                Model.gate.set();electron.command('agent-idle')
                wait(lambda:any('\"stopReason\":\"stop\"' in path.read_text(encoding='utf8').replace(' ','') for path in native_agent.glob('sessions/**/*.jsonl')))
                time.sleep(2)
            if scenario in ['terminal','preview']:
                mark(native,log,'released-'+scenario)
                released=sample_complete([native.pid],samples=2)
                for row in released:
                    names=[detail['name'].casefold() for detail in row['detail']]
                    if scenario=='preview':assert not any('msedgewebview2' in name for name in names),row
                    else:assert not any('powershell' in name or 'pwsh' in name or name.split('#')[0]=='cmd' for name in names),row
                result['releasedSamples']=released
            handles=tree_handles(rows);helpers.close_window(native);assert native.returncode==0,{'returncode':native.returncode,'log':log.read_text(encoding='utf8')};electron.close();assert electron.process.returncode==0,electron.process.returncode;assert_released(handles);handles=[];result['completeTreeExited']=True
            (output/(scenario+'.json')).write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf8');print(json.dumps({key:value for key,value in result.items() if key not in ['samples','workspace','releasedSamples']},ensure_ascii=False),flush=True)
            return result
        finally:
            Model.gate.set()
            if native is not None:helpers.close_window(native)
            if electron is not None:electron.close()
            if handles:assert_released(handles)


if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--native-exe',type=lambda value:Path(value).resolve(),required=True);parser.add_argument('--size',default='1100x650');parser.add_argument('--portable',action='store_true');parser.add_argument('--scenario',choices=['idle','history','generating','terminal','preview','core','all'],default='all');parser.add_argument('--output',type=lambda value:Path(value).resolve(),default=ROOT/'artifacts/native-validation/final-memory');args=parser.parse_args();args.output.mkdir(parents=True,exist_ok=True)
    portable=None
    if args.portable:
        portable=Path(tempfile.mkdtemp(prefix='pi-native-final-bundle-'))
        try:shutil.copytree(args.native_exe.parent,portable/'bundle');args.native_exe=portable/'bundle'/args.native_exe.name
        except Exception:shutil.rmtree(portable);raise
    frozen=hashlib.sha256(args.native_exe.read_bytes()).hexdigest();server=http.server.ThreadingHTTPServer(('127.0.0.1',0),Model);threading.Thread(target=server.serve_forever,daemon=True).start()
    try:
        results=[run(args.native_exe,scenario,args.size,args.output,server.server_port) for scenario in (['idle','history','generating','terminal','preview'] if args.scenario=='all' else ['idle','history','generating'] if args.scenario=='core' else [args.scenario])];assert hashlib.sha256(args.native_exe.read_bytes()).hexdigest()==frozen
        (args.output/'summary.json').write_text(json.dumps({'sha256':frozen,'size':args.size,'portable':args.portable,'results':[{key:value for key,value in result.items() if key not in ['samples','workspace','releasedSamples']} for result in results]},ensure_ascii=False,indent=2),encoding='utf8')
        print('NATIVE_FINAL_MEMORY_MATRIX_PASSED',flush=True)
    finally:
        Model.gate.set();server.shutdown();server.server_close()
        if portable:shutil.rmtree(portable)

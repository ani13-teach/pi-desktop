import argparse
import importlib.util
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('mcp_runtime_helpers',ROOT/'tests/native-plugin-window.py');helpers=importlib.util.module_from_spec(spec);spec.loader.exec_module(helpers);resources=helpers.resources

def run(binary,output,size):
    work=Path(tempfile.mkdtemp(prefix='pi-native-mcp-runtime-'));project,agent,home=work/'中文项目',work/'agent',work/'home'
    for path in [project,home/'roaming',home/'local']:path.mkdir(parents=True,exist_ok=True)
    session=resources.helpers.fixture(agent,project,11,True);history=agent/'sessions/memory-fixture/history.jsonl';history.write_text('\n'.join(history.read_text(encoding='utf8').splitlines()[:3])+'\n',encoding='utf8');pref=agent/'native-ui.json';pref.write_text(json.dumps({'version':1,'theme':'light','locale':'zh-CN'}),encoding='utf8');ledger=work/'mcp-ledger.txt';node=subprocess.check_output(['where.exe','node'],text=True).splitlines()[0]
    config_file=agent/'mcp.json';config_file.write_text(json.dumps({'mcpServers':{'fixture':{'command':node,'args':[str(ROOT/'tests/fixtures/mcp-server.cjs'),str(ledger)],'env':{'TOKEN':'dummy-preserved-runtime-secret'}}}}),encoding='utf8')
    def tap(t,key):return {'t':t,'type':'tap','key':key}
    def mark(t,name):return {'t':t,'type':'mark','name':name}
    events=[tap(7,'tools-info'),{'t':13,'type':'key','name':'Escape'},tap(15,'settings'),tap(18,'settings-tab-mcp'),mark(24,'mcp-runtime-loaded'),tap(26,'mcp-check'),mark(32,'mcp-runtime-checked'),tap(34,'mcp-tab-runtime'),{'t':37,'type':'wheel','key':'mcp-detail-scroll','dy':-200},tap(39,'mcp-retry'),tap(42,'mcp-confirm'),mark(48,'mcp-runtime-retried'),{'t':50,'type':'wheel','key':'mcp-detail-scroll','dy':4000},tap(52,'mcp-tab-basic'),{'t':55,'type':'wheel','key':'mcp-detail-scroll','dy':-4000},tap(57,'mcp-enabled'),tap(59,'mcp-save'),mark(64,'mcp-disabled-saved'),tap(66,'mcp-apply'),tap(69,'mcp-confirm'),mark(77,'mcp-disabled-applied'),tap(79,'mcp-entry-global-fixture'),{'t':82,'type':'wheel','key':'mcp-detail-scroll','dy':-4000},tap(84,'mcp-enabled'),tap(86,'mcp-apply'),tap(89,'mcp-confirm'),mark(98,'mcp-enabled-applied'),tap(101,'settings-close'),mark(104,'mcp-runtime-closed')]
    env=dict(os.environ)
    for key in list(env):
      if key.upper().startswith(('PI_','XDG_','WEBVIEW2_')) or any(word in key.upper() for word in ['API_KEY','TOKEN','SECRET','PASSWORD','CREDENTIAL','ELECTRON_RUN_AS_NODE']):env.pop(key,None)
    env.pop('NODE_PATH',None);env.pop('NODE_OPTIONS',None);env.update(HOME=str(home),USERPROFILE=str(home),APPDATA=str(home/'roaming'),LOCALAPPDATA=str(home/'local'),PI_CODING_AGENT_DIR=str(agent),PI_OFFLINE='1',PI_TELEMETRY='0',PI_NATIVE_CWD=str(project),PI_NATIVE_SESSION=session)
    launch=binary
    if binary in [ROOT/'native/target/debug/rust-pi.exe',ROOT/'native/target/release/rust-pi.exe']:
      env.update(PI_NATIVE_ROOT=str(ROOT),PI_NATIVE_NODE=node);launch=work/'rust-pi.exe';shutil.copy2(binary,launch)
      for dll in binary.parent.glob('*.dll'):shutil.copy2(dll,launch.parent/dll.name)
    script=work/'actions.json';script.write_text(json.dumps({'events':events}),encoding='utf8');log=output/f'{size}-mcp-runtime.log'
    def pids():
      escaped=str(ledger).replace("'","''");command=f"@(Get-CimInstance Win32_Process | Where-Object {{$_.Name -eq 'node.exe' -and $_.CommandLine.Contains('{escaped}')}} | Select-Object -ExpandProperty ProcessId) | ConvertTo-Json -Compress";raw=subprocess.check_output(['powershell.exe','-NoProfile','-Command',command],text=True).strip();value=json.loads(raw) if raw else [];return value if isinstance(value,list) else [value]
    with log.open('w',encoding='utf8') as handle:
      process=subprocess.Popen([str(launch),'--window-script',str(script),'--size',size],cwd=project,env=env,stdout=handle,stderr=subprocess.STDOUT)
      try:
        for marker in [event['name'] for event in events if event.get('type')=='mark']:
          resources.wait_for(process,log,marker);calls=ledger.read_text(encoding='utf8').splitlines();assert 'tools/call' not in calls,calls;active=pids();current=json.loads(config_file.read_text(encoding='utf8'))['mcpServers']['fixture'];assert current['env']['TOKEN']=='dummy-preserved-runtime-secret' and current['args']==[str(ROOT/'tests/fixtures/mcp-server.cjs'),str(ledger)],current
          if marker in ['mcp-runtime-loaded','mcp-runtime-checked']:assert calls.count('initialize')==1 and active,calls
          if marker=='mcp-runtime-retried':assert calls.count('initialize')>=2 and active,calls
          if marker=='mcp-disabled-saved':assert current['enabled'] is False and active,current
          if marker=='mcp-disabled-applied':assert not active,active
          if marker in ['mcp-enabled-applied','mcp-runtime-closed']:assert current['enabled'] is True and calls.count('initialize')>=3 and active,(current,calls,active)
          resources.helpers.capture_native(process,output/f'{size}-{marker}.png');print(json.dumps({'size':size,'step':marker,'serverPids':active}),flush=True)
      except Exception:
        if process.poll() is None:resources.helpers.capture_native(process,output/f'{size}-failure.png')
        print('Retained fixture: '+str(work),flush=True);raise
      finally:resources.helpers.close_window(process)
    assert not pids(),'MCP process survived native exit';assert 'dummy-preserved-runtime-secret' not in log.read_text(encoding='utf8');print(json.dumps({'size':size,'passed':['real-session-tools','connection-check-no-business-call','retry','save-no-reconnect','disable-apply-stops-server','save-apply-reconnects','credentials-preserved','exit-reaps-server'],'workspace':str(work)},ensure_ascii=False),flush=True)
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--native-exe',type=lambda value:Path(value).resolve(),default=ROOT/'native/target/debug/rust-pi.exe');p.add_argument('--output',type=lambda value:Path(value).resolve(),default=ROOT/'artifacts/native-validation/mcp-runtime');p.add_argument('--size',default='900x650');args=p.parse_args();args.output.mkdir(parents=True,exist_ok=True);run(args.native_exe,args.output,args.size)

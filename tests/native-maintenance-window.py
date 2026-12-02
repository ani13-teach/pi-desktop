import argparse
import ctypes
from ctypes import wintypes
import importlib.util
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import time

ROOT=Path(__file__).resolve().parents[1]
def load(name,file):
    spec=importlib.util.spec_from_file_location(name,ROOT/'tests'/file)
    module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module);return module
resources=load('maintenance_resources','native-resource-window.py')
uploads=load('maintenance_uploads','native-upload-window.py')

def stale(path):
    path.write_text('stale artifact',encoding='utf8');timestamp=time.time()-9*24*60*60;os.utime(path,(timestamp,timestamp))

def cancel_picker(process):
    dialogs=[]
    @uploads.CALLBACK
    def find(hwnd,_):
        pid=wintypes.DWORD();uploads.user32.GetWindowThreadProcessId(hwnd,ctypes.byref(pid))
        name=ctypes.create_unicode_buffer(256);uploads.user32.GetClassNameW(hwnd,name,256)
        if pid.value==process.pid and name.value=='#32770' and uploads.user32.IsWindowVisible(hwnd):dialogs.append(hwnd)
        return True
    uploads.user32.EnumWindows(find,0)
    assert dialogs,'Save picker not found'
    button=uploads.user32.GetDlgItem(dialogs[0],2);assert button
    uploads.user32.SendMessageW(button,0x00F5,0,0)

def exported(path):
    records=[json.loads(line) for line in path.read_text(encoding='utf8').splitlines() if line]
    assert records[0]['type']=='export.metadata' and records[-1]['type']=='export.summary',records
    assert records[0]['schemaVersion']==2

def run(binary,output,size,reference=False):
    work=Path(tempfile.mkdtemp(prefix='pi-native-maintenance-'));project,agent,home=work/'中文项目',work/'agent',work/'home'
    for path in [project,agent,home/'roaming',home/'local',home/'Desktop',home/'Documents',home/'Downloads']:path.mkdir(parents=True,exist_ok=True)
    subprocess.run(['git','init','--quiet',str(project)],check=True)
    (project/'.gitignore').write_text('.tmp-*\n',encoding='utf8')
    (agent/'settings.json').write_text('{"packages":[]}',encoding='utf8')
    preferences=agent/'native-ui.json';preferences.write_text(json.dumps({'version':1,'theme':'light','locale':'zh-CN','localCleanupEnabled':False,'keep':{'sentinel':True}}),encoding='utf8')
    old=project/'.tmp-old.log';stale(old)
    tracked=project/'user.log';stale(tracked)
    recent=project/'.tmp-current.log';recent.write_text('recent',encoding='utf8')
    automatic=project/'.tmp-automatic.log';cache=work/'缓存 诊断.jsonl'
    events=[{'t':4,'type':'tap','key':'settings'},
      {'t':7,'type':'wheel','key':'settings-content-scroll','dy':-2400},{'t':8,'type':'mark','name':'maintenance-open'},
      {'t':9,'type':'tap','key':'general-cleanup-now'},{'t':13,'type':'mark','name':'manual-cleaned'},
      {'t':13.5,'type':'wheel','key':'settings-content-scroll','dy':150},{'t':14,'type':'tap','key':'general-cleanup-enabled'},{'t':15,'type':'mark','name':'cleanup-draft'},
      {'t':16,'type':'tap','key':'general-save'},{'t':21,'type':'mark','name':'automatic-cleaned'},
      {'t':22,'type':'tap','key':'general-cache-export'},{'t':23,'type':'mark','name':'export-picker'},
      {'t':28,'type':'mark','name':'exported'},
      {'t':29,'type':'tap','key':'general-cache-export'},{'t':30,'type':'mark','name':'cancel-picker'},
      {'t':33,'type':'mark','name':'export-cancelled'},{'t':34,'type':'key','name':'Escape'},{'t':36,'type':'mark','name':'closed'}]
    script=work/'actions.json';script.write_text(json.dumps({'events':events}),encoding='utf8')
    env=dict(os.environ)
    for key in list(env):
      if key.upper().startswith(('PI_','XDG_','WEBVIEW2_')) or any(word in key.upper() for word in ['API_KEY','TOKEN','SECRET','PASSWORD','CREDENTIAL','ELECTRON_RUN_AS_NODE']):env.pop(key,None)
    env.pop('NODE_PATH',None);env.pop('NODE_OPTIONS',None)
    env.update(HOME=str(home),USERPROFILE=str(home),APPDATA=str(home/'roaming'),LOCALAPPDATA=str(home/'local'),PI_CODING_AGENT_DIR=str(agent),PI_OFFLINE='1',PI_TELEMETRY='0',PI_NATIVE_CWD=str(project),PI_NATIVE_THEME='light')
    launch=binary
    if binary in [ROOT/'native/target/debug/rust-pi.exe',ROOT/'native/target/release/rust-pi.exe']:
      env.update(PI_NATIVE_ROOT=str(ROOT),PI_NATIVE_NODE=subprocess.check_output(['where.exe','node'],text=True).splitlines()[0])
      launch=work/'rust-pi.exe';shutil.copy2(binary,launch)
      for dll in binary.parent.glob('*.dll'):shutil.copy2(dll,launch.parent/dll.name)
    log=output/f'{size}-maintenance.log'
    with log.open('w',encoding='utf8') as handle:
      process=subprocess.Popen([str(launch),'--window-script',str(script),'--size',size],cwd=project,env=env,stdout=handle,stderr=subprocess.STDOUT)
      try:
        for marker in ['maintenance-open','manual-cleaned','cleanup-draft','automatic-cleaned','export-picker','exported','cancel-picker','export-cancelled','closed']:
          resources.wait_for(process,log,marker)
          if marker=='maintenance-open':assert old.exists()
          if marker=='manual-cleaned':
            assert not old.exists(),'Manual cleanup did not remove stale ignored log'
            assert tracked.exists() and recent.exists(),'Cleanup removed user/recent files'
            stale(automatic)
          if marker=='cleanup-draft':assert not json.loads(preferences.read_text(encoding='utf8'))['localCleanupEnabled'] and automatic.exists(),'Unsaved cleanup draft took effect'
          if marker=='automatic-cleaned':
            value=json.loads(preferences.read_text(encoding='utf8'));assert value['localCleanupEnabled'] and value['keep']['sentinel'],value
            assert not automatic.exists(),'Automatic cleanup did not run after save'
            assert value['cleanupLastRun'][str(project)]>0,value
          if marker=='export-picker':uploads.pick_files(process,[cache]);continue
          if marker=='exported':exported(cache);before=cache.read_bytes()
          if marker=='cancel-picker':cancel_picker(process);continue
          if marker=='export-cancelled':assert cache.read_bytes()==before
          if marker=='closed':
            rows=resources.helpers.sample([process.pid],samples=1);details=(rows[0] if isinstance(rows,list) else rows)['detail'];assert not any('msedgewebview2' in str(item).lower() for item in details)
          resources.helpers.capture_native(process,output/f'{size}-{marker}.png');print(json.dumps({'size':size,'step':marker}),flush=True)
      except Exception:
        if process.poll() is None:resources.helpers.capture_native(process,output/f'{size}-failure.png')
        print('Retained fixture: '+str(work),flush=True);raise
      finally:resources.helpers.close_window(process)
    throttled=project/'.tmp-throttled.log';stale(throttled)
    for stage in ['daily-throttle','daily-expired']:
      if stage=='daily-expired':
        value=json.loads(preferences.read_text(encoding='utf8'));value['cleanupLastRun'][str(project)]=int((time.time()-25*60*60)*1000);preferences.write_text(json.dumps(value),encoding='utf8')
      script.write_text(json.dumps({'events':[{'t':8,'type':'mark','name':stage}]}),encoding='utf8');restart=output/f'{size}-{stage}.log'
      with restart.open('w',encoding='utf8') as handle:
        process=subprocess.Popen([str(launch),'--window-script',str(script),'--size',size],cwd=project,env=env,stdout=handle,stderr=subprocess.STDOUT)
        try:
          resources.wait_for(process,restart,stage)
          assert throttled.exists()==(stage=='daily-throttle'),stage
          assert tracked.exists() and recent.exists() and (agent/'settings.json').exists()
          resources.helpers.capture_native(process,output/f'{size}-{stage}.png');print(json.dumps({'size':size,'step':stage}),flush=True)
        finally:resources.helpers.close_window(process)
    if reference:
      reference_old=project/'.tmp-reference.log';stale(reference_old)
      reference_agent=work/'reference-agent';reference_agent.mkdir();(reference_agent/'settings.json').write_text('{"packages":[]}',encoding='utf8')
      electron=resources.helpers.Electron(dict(env,PI_CODING_AGENT_DIR=str(reference_agent),PI_COMPARE_THEME='light'),work)
      try:
        width,height=map(int,size.split('x'));electron.command('resize',width=width,height=height)
        electron.command('general-open');electron.command('maintenance-position');electron.command('capture',path=str(output/f'{size}-electron-maintenance.png'))
        electron.command('maintenance-clean');assert not reference_old.exists();electron.command('capture',path=str(output/f'{size}-electron-cleaned.png'))
        reference_cache=work/'缓存 原版.jsonl';electron.command('maintenance-export',path=str(reference_cache));exported(reference_cache)
        electron.command('capture',path=str(output/f'{size}-electron-exported.png'))
        print(json.dumps({'reference':'Electron','size':size,'maintenance':'passed'}),flush=True)
      finally:electron.close()
    print(json.dumps({'size':size,'passed':['manual-cleanup','retains-user-and-recent-files','draft-inactive','automatic-on-save','unknown-preferences-preserved','native-save-picker','jsonl-metadata-and-summary','export-cancel','restart-daily-throttle','expired-daily-cleanup','no-browser'],'workspace':str(work)},ensure_ascii=False),flush=True)

if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--native-exe',type=lambda value:Path(value).resolve(),default=ROOT/'native/target/debug/rust-pi.exe');p.add_argument('--output',type=lambda value:Path(value).resolve(),default=ROOT/'artifacts/native-validation/maintenance');p.add_argument('--size',default='1100x650');p.add_argument('--reference',action='store_true');args=p.parse_args();args.output.mkdir(parents=True,exist_ok=True);run(args.native_exe,args.output,args.size,args.reference)

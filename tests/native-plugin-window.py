import argparse
import ctypes
import importlib.util
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
from urllib.parse import quote

ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('plugin_resources',ROOT/'tests/native-resource-window.py');resources=importlib.util.module_from_spec(spec);spec.loader.exec_module(resources)

def clipboard_text():
    user=ctypes.WinDLL("user32");kernel=ctypes.WinDLL("kernel32");user.GetClipboardData.restype=ctypes.c_void_p;kernel.GlobalLock.argtypes=[ctypes.c_void_p];kernel.GlobalLock.restype=ctypes.c_void_p;kernel.GlobalUnlock.argtypes=[ctypes.c_void_p]
    if not user.OpenClipboard(None):raise RuntimeError("Clipboard unavailable")
    try:
      handle=user.GetClipboardData(13);pointer=kernel.GlobalLock(handle)
      if not pointer:raise RuntimeError("Text clipboard unavailable")
      try:return ctypes.wstring_at(pointer)
      finally:kernel.GlobalUnlock(handle)
    finally:user.CloseClipboard()

def run(binary,output,size,reference=False,edges=False,edges_only=False):
    edges=edges or edges_only
    work=Path(tempfile.mkdtemp(prefix='pi-native-plugins-'));project,agent,home=work/'中文项目',work/'agent',work/'home'
    for path in [project,home/'roaming',home/'local']:path.mkdir(parents=True,exist_ok=True)
    session=resources.helpers.fixture(agent,project,9,history=True)
    history=agent/'sessions/memory-fixture/history.jsonl';history.write_text('\n'.join(history.read_text(encoding='utf8').splitlines()[:4])+'\n',encoding='utf8')
    packages=[]
    for suffix in ['a','b']:
      package=project/f'local plugin {suffix}';skill=package/'skills'/f'local-{suffix}-skill';skill.mkdir(parents=True)
      (package/'package.json').write_text(json.dumps({'name':f'pi-local-{suffix}','version':'0.1.0','pi':{'skills':['./skills']}}),encoding='utf8')
      (skill/'SKILL.md').write_text(f'---\nname: local-{suffix}-skill\ndescription: Local fixture skill {suffix}\n---\n中文插件测试内容 {suffix}。\n',encoding='utf8');packages.append(package)
    settings=agent/'settings.json';value=json.loads(settings.read_text(encoding='utf8')) if settings.exists() else {};value.update(packages=[str(packages[0])],nativeFixture={'preserved':True});settings.write_text(json.dumps(value,ensure_ascii=False),encoding='utf8')
    (agent/'native-ui.json').write_text(json.dumps({'version':1,'theme':'light','locale':'zh-CN'}),encoding='utf8')
    events=[{'t':4,'type':'tap','key':'settings'},{'t':7,'type':'tap','key':'settings-tab-plugins'},
      {'t':10,'type':'wheel','key':'plugin-list-scroll','dy':-250},
      {'t':11,'type':'tap','key':'plugin-'+quote('global\0'+str(packages[0]),safe='')},{'t':13,'type':'mark','name':'plugin-loaded'},
      {'t':13.3,'type':'tap','key':'plugin-copy-source'},{'t':13.7,'type':'mark','name':'plugin-source-copied'},
      {'t':14,'type':'tap','key':'plugin-enabled'},{'t':18,'type':'mark','name':'plugin-disabled'},
      {'t':19,'type':'tap','key':'plugin-enabled'},{'t':23,'type':'mark','name':'plugin-enabled'},
      {'t':24,'type':'tap','key':'plugin-add'},{'t':26,'type':'tap','key':'plugin-source'},{'t':26.3,'paste':str(packages[1])},{'t':27,'type':'mark','name':'plugin-add'},
      {'t':28,'type':'tap','key':'plugin-install'},{'t':34,'type':'mark','name':'plugin-installed'},
      {'t':35,'type':'tap','key':'plugin-remove'},{'t':37,'type':'mark','name':'remove-confirmation'},
      {'t':38,'type':'tap','key':'plugin-remove-cancel'},{'t':40,'type':'mark','name':'remove-cancelled'},
      {'t':41,'type':'tap','key':'plugin-remove'},{'t':42,'type':'tap','key':'plugin-remove-confirm'},{'t':47,'type':'mark','name':'plugin-removed'},
      {'t':48,'type':'tap','key':'plugin-reload'},{'t':54,'type':'mark','name':'plugin-reloaded'},
      {'t':55,'type':'tap','key':'settings-close'},{'t':58,'type':'mark','name':'plugins-closed'}]
    for event in events:
      if event['t']>=14:event['t']+=3
    script=work/'actions.json';script.write_text(json.dumps({'events':events}),encoding='utf8');env=dict(os.environ)
    for key in list(env):
      if key.upper().startswith(('PI_','XDG_','WEBVIEW2_')) or any(word in key.upper() for word in ['API_KEY','TOKEN','SECRET','PASSWORD','CREDENTIAL','ELECTRON_RUN_AS_NODE']):env.pop(key,None)
    env.pop('NODE_PATH',None);env.pop('NODE_OPTIONS',None);env.update(HOME=str(home),USERPROFILE=str(home),APPDATA=str(home/'roaming'),LOCALAPPDATA=str(home/'local'),PI_CODING_AGENT_DIR=str(agent),PI_OFFLINE='1',PI_TELEMETRY='0',PI_NATIVE_CWD=str(project),PI_NATIVE_SESSION=session)
    launch=binary
    if binary in [ROOT/'native/target/debug/rust-pi.exe',ROOT/'native/target/release/rust-pi.exe']:
      env.update(PI_NATIVE_ROOT=str(ROOT),PI_NATIVE_NODE=subprocess.check_output(['where.exe','node'],text=True).splitlines()[0]);launch=work/'rust-pi.exe';shutil.copy2(binary,launch)
      for dll in binary.parent.glob('*.dll'):shutil.copy2(dll,launch.parent/dll.name)
    log=output/f'{size}-plugins.log'
    with log.open('w',encoding='utf8') as handle:
      process=subprocess.Popen([str(launch),'--window-script',str(script),'--size',size],cwd=project,env=env,stdout=handle,stderr=subprocess.STDOUT)
      try:
        for marker in [] if edges_only else ['plugin-loaded','plugin-source-copied','plugin-disabled','plugin-enabled','plugin-add','plugin-installed','remove-confirmation','remove-cancelled','plugin-removed','plugin-reloaded','plugins-closed']:
          resources.wait_for(process,log,marker);saved=json.loads(settings.read_text(encoding='utf8'));assert saved['nativeFixture']=={'preserved':True},saved
          entries=saved['packages'];first=entries[0];assert (first if isinstance(first,str) else first['source'])==str(packages[0]),entries
          if marker=='plugin-source-copied':assert clipboard_text()==str(packages[0])
          if marker=='plugin-disabled':assert isinstance(first,dict) and all(first[key]==[] for key in ['extensions','skills','prompts','themes']),first
          else:assert isinstance(first,str),first
          assert len(entries)==(2 if marker in ['plugin-installed','remove-confirmation','remove-cancelled'] else 1),entries
          for package in packages:assert (package/'package.json').exists() and list(package.glob('skills/*/SKILL.md'))
          resources.helpers.capture_native(process,output/f'{size}-{marker}.png');print(json.dumps({'size':size,'step':marker}),flush=True)
        rows=resources.helpers.sample([process.pid],samples=1);details=(rows[0] if isinstance(rows,list) else rows)['detail'];assert not any('msedgewebview2' in str(item).lower() for item in details)
      except Exception:
        if process.poll() is None:resources.helpers.capture_native(process,output/f'{size}-failure.png')
        print('Retained fixture: '+str(work),flush=True);raise
      finally:resources.helpers.close_window(process)
    if edges:
      extension=agent/"extensions/local-standalone.ts";extension.parent.mkdir(exist_ok=True);extension.write_text("export default function () {}\n",encoding="utf8")
      missing=str(project/"missing-local-plugin")
      edge_events=[{'t':4,'type':'tap','key':'settings'},{'t':7,'type':'tap','key':'settings-tab-plugins'},
        {'t':9,'type':'tap','key':'plugin-search'},{'t':9.2,'paste':'Code Mode'},{'t':11,'type':'tap','key':'plugin-'+quote('global\0builtin:codemode',safe='')},
        {'t':12,'type':'tap','key':'plugin-enabled'},{'t':16,'type':'mark','name':'official-disabled'},{'t':17,'type':'tap','key':'plugin-enabled'},{'t':21,'type':'mark','name':'official-enabled'},
        {'t':22,'type':'tap','key':'plugin-search'},{'t':22.2,'type':'key','name':'a','cmd':True},{'t':22.4,'paste':'local-standalone'},
        {'t':25,'type':'tap','key':'plugin-'+quote('extension\0'+str(extension),safe='')},{'t':26,'type':'tap','key':'plugin-remove'},{'t':27,'type':'tap','key':'plugin-remove-confirm'},{'t':31,'type':'mark','name':'standalone-removed'},
        {'t':33,'type':'tap','key':'plugin-add'},{'t':35,'type':'tap','key':'plugin-source'},{'t':35.2,'paste':missing},{'t':37,'type':'tap','key':'plugin-install'},{'t':42,'type':'mark','name':'failed-install'},
        {'t':44,'type':'tap','key':'plugin-source'},{'t':44.2,'type':'key','name':'a','cmd':True},{'t':44.4,'type':'key','name':'c','cmd':True},{'t':46,'type':'mark','name':'failed-input-retained'}]
      script.write_text(json.dumps({'events':edge_events}),encoding='utf8');edge_log=output/f'{size}-plugin-edges.log'
      with edge_log.open('w',encoding='utf8') as handle:
        process=subprocess.Popen([str(launch),'--window-script',str(script),'--size',size],cwd=project,env=env,stdout=handle,stderr=subprocess.STDOUT)
        try:
          for marker in ['official-disabled','official-enabled','standalone-removed','failed-install','failed-input-retained']:
            resources.wait_for(process,edge_log,marker);saved=json.loads(settings.read_text(encoding='utf8'));assert saved['nativeFixture']=={'preserved':True} and len(saved['packages'])==1,saved
            assert saved['officialPlugins']['codemode']==(marker!='official-disabled'),saved
            if marker in ['standalone-removed','failed-install','failed-input-retained']:assert any('local-standalone.ts' in value for value in saved['removedLocalExtensions'])
            if marker=='failed-input-retained':assert clipboard_text()==missing
            assert extension.exists();resources.helpers.capture_native(process,output/f'{size}-{marker}.png');print(json.dumps({'size':size,'edge':marker}),flush=True)
        except Exception:
          if process.poll() is None:resources.helpers.capture_native(process,output/f'{size}-edge-failure.png')
          print('Retained fixture: '+str(work),flush=True);raise
        finally:resources.helpers.close_window(process)
    if reference:
      electron=resources.helpers.Electron(dict(env,PI_COMPARE_THEME='light'),work)
      try:
        width,height=map(int,size.split('x'));electron.command('resize',width=width,height=height);electron.command('general-open');electron.command('plugins-open');electron.command('plugin-select',name='pi-local-a');electron.command('capture',path=str(output/f'{size}-electron-plugin.png'));electron.command('plugin-add');electron.command('capture',path=str(output/f'{size}-electron-add.png'));print(json.dumps({'reference':'Electron','size':size,'plugins':'passed'}),flush=True)
      finally:electron.close()
    print(json.dumps({'size':size,'passed':['list-detail','copy-source','disable-enable','install-local-path-with-spaces','remove-confirm-cancel','local-files-retained','unknown-settings-preserved','session-reload','no-browser'],'workspace':str(work)},ensure_ascii=False),flush=True)

if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--native-exe',type=lambda value:Path(value).resolve(),default=ROOT/'native/target/debug/rust-pi.exe');p.add_argument('--output',type=lambda value:Path(value).resolve(),default=ROOT/'artifacts/native-validation/plugins');p.add_argument('--size',default='900x650');p.add_argument('--reference',action='store_true');p.add_argument('--edges',action='store_true');p.add_argument('--edges-only',action='store_true');args=p.parse_args();args.output.mkdir(parents=True,exist_ok=True);run(args.native_exe,args.output,args.size,args.reference,args.edges,args.edges_only)

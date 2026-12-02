import argparse
import importlib.util
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('mcp_helpers',ROOT/'tests/native-plugin-window.py');helpers=importlib.util.module_from_spec(spec);spec.loader.exec_module(helpers);resources=helpers.resources

def run(binary,output,size,reference=False):
    work=Path(tempfile.mkdtemp(prefix='pi-native-mcp-editor-'));project,agent,home=work/'中文项目',work/'agent',work/'home'
    for path in [project,home/'roaming',home/'local']:path.mkdir(parents=True,exist_ok=True)
    resources.helpers.fixture(agent,project,11);pref=agent/'native-ui.json';pref.write_text(json.dumps({'version':1,'theme':'light','locale':'zh-CN','unknown':'retained'}),encoding='utf8')
    config_file=agent/'mcp.json';config_file.write_text(json.dumps({'unknown':{'keep':True},'mcpServers':{'first':{'command':'node','args':['first.js','--token','dummy-hidden-argument'],'env':{'TOKEN':'dummy-existing-secret'},'headers':{'Authorization':'Bearer dummy-header'},'future':{'retained':7}},'second':{'url':'http://127.0.0.1:9/mcp','enabled':False}}}),encoding='utf8');reference_agent=work/'reference-agent'
    if reference:shutil.copytree(agent,reference_agent)
    def tap(t,key):return {'t':t,'type':'tap','key':key}
    def paste(t,key,value):return [tap(t,key),{'t':t+.15,'type':'key','name':'a','cmd':True},{'t':t+.3,'paste':value}]
    events=[tap(6,'settings'),tap(9,'settings-tab-mcp'),{'t':13,'type':'mark','name':'mcp-loaded'},{'t':14,'type':'wheel','key':'mcp-detail-scroll','dy':-450},*paste(15,'mcp-field-endpoint','node-new'),tap(18,'mcp-entry-global-second'),{'t':21,'type':'mark','name':'mcp-discard-prompt'},tap(23,'mcp-cancel'),{'t':24,'type':'wheel','key':'mcp-detail-scroll','dy':4000},tap(25,'mcp-tab-advanced'),{'t':27,'type':'wheel','key':'mcp-detail-scroll','dy':-300},*paste(28,'mcp-field-advanced','{"headers":{"Authorization":"__PI_DESKTOP_REDACTED__"},"future":{"retained":7},"timeout":1234}'),tap(31,'mcp-save'),{'t':35,'type':'mark','name':'mcp-advanced-saved'},tap(37,'mcp-tab-basic'),{'t':39,'type':'wheel','key':'mcp-detail-scroll','dy':-150 if size.startswith('1100') else -750},*paste(42,'mcp-field-env-name','NEW_TOKEN'),*paste(44,'mcp-field-env-value','dummy-new-secret'),tap(47,'mcp-env-add'),tap(49,'mcp-save'),{'t':53,'type':'mark','name':'mcp-env-saved'},tap(55,'mcp-entry-global-second'),tap(58,'mcp-delete'),{'t':61,'type':'mark','name':'mcp-delete-prompt'},tap(63,'mcp-cancel'),{'t':66,'type':'mark','name':'mcp-delete-cancelled'},tap(68,'mcp-add'),*paste(71,'mcp-field-name','created'),{'t':72,'type':'wheel','key':'mcp-detail-scroll','dy':-450},*paste(73,'mcp-field-endpoint','node'),*paste(75,'mcp-field-args','[1]'),tap(78,'mcp-save'),{'t':82,'type':'mark','name':'mcp-invalid-args'},*paste(84,'mcp-field-args','["created.js"]'),tap(87,'mcp-save'),{'t':91,'type':'mark','name':'mcp-created'},tap(93,'mcp-delete'),tap(96,'mcp-confirm'),{'t':100,'type':'mark','name':'mcp-deleted'},tap(102,'mcp-entry-global-first'),{'t':105,'type':'mark','name':'mcp-before-conflict'},{'t':106,'type':'wheel','key':'mcp-detail-scroll','dy':-450},*paste(107,'mcp-field-endpoint','conflicted-draft'),tap(110,'mcp-save'),{'t':114,'type':'mark','name':'mcp-conflict'},tap(116,'mcp-refresh'),tap(119,'mcp-confirm'),{'t':123,'type':'mark','name':'mcp-refreshed'},tap(125,'mcp-entry-global-second'),tap(128,'settings-close'),tap(131,'settings'),{'t':135,'type':'mark','name':'mcp-restored'},tap(138,'settings-close'),{'t':141,'type':'mark','name':'mcp-closed'}]
    env=dict(os.environ)
    for key in list(env):
      if key.upper().startswith(('PI_','XDG_','WEBVIEW2_')) or any(word in key.upper() for word in ['API_KEY','TOKEN','SECRET','PASSWORD','CREDENTIAL','ELECTRON_RUN_AS_NODE']):env.pop(key,None)
    env.pop('NODE_PATH',None);env.pop('NODE_OPTIONS',None);env.update(HOME=str(home),USERPROFILE=str(home),APPDATA=str(home/'roaming'),LOCALAPPDATA=str(home/'local'),PI_CODING_AGENT_DIR=str(agent),PI_OFFLINE='1',PI_TELEMETRY='0',PI_NATIVE_CWD=str(project))
    launch=binary
    if binary in [ROOT/'native/target/debug/rust-pi.exe',ROOT/'native/target/release/rust-pi.exe']:
      env.update(PI_NATIVE_ROOT=str(ROOT),PI_NATIVE_NODE=subprocess.check_output(['where.exe','node'],text=True).splitlines()[0]);launch=work/'rust-pi.exe';shutil.copy2(binary,launch)
      for dll in binary.parent.glob('*.dll'):shutil.copy2(dll,launch.parent/dll.name)
    phases=[('first',events),('restart',[tap(6,'settings'),{'t':12,'type':'mark','name':'mcp-restarted'},tap(15,'settings-close')]),('project',[tap(6,'settings'),tap(10,'mcp-scope-project'),tap(13,'mcp-add'),{'t':17,'type':'mark','name':'mcp-project-locked'},tap(19,'settings-tab-skills'),tap(22,'project-trust'),tap(25,'confirm-trust'),tap(29,'settings-tab-mcp'),tap(32,'mcp-scope-project'),tap(35,'mcp-add'),*paste(38,'mcp-field-name','first'),{'t':41,'type':'wheel','key':'mcp-detail-scroll','dy':-4000},tap(44,'mcp-enabled'),tap(47,'mcp-save'),{'t':52,'type':'mark','name':'mcp-project-override'},tap(55,'mcp-scope-global'),{'t':59,'type':'mark','name':'mcp-global-retained'},tap(61,'settings-close')])]
    for phase,actions in phases:
      script=work/f'{phase}.json';script.write_text(json.dumps({'events':actions}),encoding='utf8');log=output/f'{size}-{phase}.log'
      with log.open('w',encoding='utf8') as handle:
        process=subprocess.Popen([str(launch),'--window-script',str(script),'--size',size],cwd=project,env=env,stdout=handle,stderr=subprocess.STDOUT)
        try:
          for marker in [event['name'] for event in actions if event.get('type')=='mark']:
            resources.wait_for(process,log,marker);current=json.loads(config_file.read_text(encoding='utf8'));servers=current['mcpServers'];first=servers['first'];assert current['unknown']=={'keep':True};assert first['args']==['first.js','--token','dummy-hidden-argument'] and first['env']['TOKEN']=='dummy-existing-secret' and first['headers']['Authorization']=='Bearer dummy-header' and first['future']=={'retained':7},first
            if marker in ['mcp-loaded','mcp-discard-prompt']:assert first['command']=='node',first
            if marker=='mcp-advanced-saved':assert first['command']=='node-new' and first['timeout']==1234,first
            if marker=='mcp-env-saved':assert first['env']['NEW_TOKEN']=='dummy-new-secret',first
            if marker in ['mcp-delete-prompt','mcp-delete-cancelled']:assert 'second' in servers
            if marker=='mcp-invalid-args':assert 'created' not in servers
            if marker=='mcp-created':assert servers['created']['args']==['created.js'],servers
            if marker=='mcp-deleted':assert 'created' not in servers
            if marker=='mcp-before-conflict':first['externalChange']=1;config_file.write_text(json.dumps(current),encoding='utf8')
            if marker=='mcp-conflict':assert first['command']=='node-new' and first['externalChange']==1,first
            if marker in ['mcp-restored','mcp-restarted']:
              nav=json.loads(pref.read_text(encoding='utf8'));selection=json.loads(nav['settingsNavigation']['selections'][json.dumps(['mcp',str(project)],ensure_ascii=False,separators=(',',':'))]);assert selection=={'scope':'global','name':'second','runtime':False},selection
            if marker in ['mcp-project-override','mcp-global-retained']:
              override=json.loads((project/'.pi/mcp.json').read_text(encoding='utf8'))['mcpServers']['first'];assert override['enabled'] is False and 'command' not in override and 'args' not in override and 'env' not in override,override;assert (agent/'trust.json').exists()
            if marker=='mcp-project-locked':assert not (project/'.pi/mcp.json').exists() and not (agent/'trust.json').exists()
            if marker=='mcp-closed':
              rows=resources.helpers.sample([process.pid],samples=1);details=(rows[0] if isinstance(rows,list) else rows)['detail'];assert not any('msedgewebview2' in str(item).lower() for item in details)
            resources.helpers.capture_native(process,output/f'{size}-{marker}.png');print(json.dumps({'size':size,'step':marker}),flush=True)
        except Exception:
          if process.poll() is None:resources.helpers.capture_native(process,output/f'{size}-failure.png')
          print('Retained fixture: '+str(work),flush=True);raise
        finally:resources.helpers.close_window(process)
    if reference:
      electron=resources.helpers.Electron(dict(env,PI_CODING_AGENT_DIR=str(reference_agent),PI_COMPARE_THEME='light'),work)
      try:
        width,height=map(int,size.split('x'));electron.command('resize',width=width,height=height);electron.command('settings-nav-open');electron.command('settings-nav-section',label='MCP 工具服务');electron.command('capture',path=str(output/f'{size}-electron-mcp-basic.png'));print(json.dumps({'reference':'Electron','size':size,'mcp':'passed'}),flush=True)
      finally:electron.close()
    print(json.dumps({'size':size,'passed':['draft-discard-cancel','advanced-edit','protected-env-add','credentials-preserved','delete-cancel','create-delete','invalid-args','revision-conflict','refresh','navigation-restart','project-inherited-override','untrusted-editor-locked','explicit-project-trust','no-browser'],'workspace':str(work)},ensure_ascii=False),flush=True)
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--native-exe',type=lambda value:Path(value).resolve(),default=ROOT/'native/target/debug/rust-pi.exe');p.add_argument('--output',type=lambda value:Path(value).resolve(),default=ROOT/'artifacts/native-validation/mcp-editor');p.add_argument('--size',default='900x650');p.add_argument('--reference',action='store_true');args=p.parse_args();args.output.mkdir(parents=True,exist_ok=True);run(args.native_exe,args.output,args.size,args.reference)

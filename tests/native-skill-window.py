import argparse
import http.server
import importlib.util
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import threading
from urllib.parse import urlparse,parse_qs
ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('skills_plugin_helpers',ROOT/'tests/native-plugin-window.py');helpers=importlib.util.module_from_spec(spec);spec.loader.exec_module(helpers);resources=helpers.resources

class Search(http.server.BaseHTTPRequestHandler):
    queries=[]
    def log_message(self,*args):pass
    def do_GET(self):
      parsed=urlparse(self.path);self.queries.append(parse_qs(parsed.query).get('q',[''])[0]);value={'skills':[{'id':'fixture/skills/native-install','name':'native-install','source':'fixture/skills','installs':1234}]};body=json.dumps(value).encode();self.send_response(200);self.send_header('Content-Type','application/json');self.send_header('Content-Length',str(len(body)));self.end_headers();self.wfile.write(body)

def run(binary,output,size,reference=False):
    work=Path(tempfile.mkdtemp(prefix='pi-native-skills-'));project,agent,home=work/'中文项目',work/'agent',work/'home'
    for path in [project,home/'roaming',home/'local',home/'.agents']:path.mkdir(parents=True,exist_ok=True)
    resources.helpers.fixture(agent,project,9)
    skill=agent/'skills/native-window-skill/SKILL.md';skill.parent.mkdir(parents=True);skill.write_text('---\nname: native-window-skill\ndescription: 中文技能搜索与状态验证\nfixture-unknown: retained\n---\n中文技能正文🙂。\n',encoding='utf8')
    project_skill=project/'.pi/skills/project-hidden/SKILL.md';project_skill.parent.mkdir(parents=True);project_skill.write_text('---\nname: project-hidden\ndescription: untrusted project fixture\n---\nDo not load before trust.\n',encoding='utf8')
    (home/'.agents/.skill-lock.json').write_text(json.dumps({'skills':{'native-window-skill':{'source':str(skill.parent),'sourceType':'local','skillPath':str(skill.parent),'skillFolderHash':'123456789abcdef'}}}),encoding='utf8')
    (agent/'native-ui.json').write_text(json.dumps({'version':1,'theme':'light','locale':'zh-CN'}),encoding='utf8')
    Search.queries=[];server=http.server.ThreadingHTTPServer(('127.0.0.1',0),Search);threading.Thread(target=server.serve_forever,daemon=True).start()
    events=[{'t':4,'type':'tap','key':'settings'},{'t':7,'type':'tap','key':'settings-tab-skills'},{'t':10,'type':'mark','name':'skill-detail'},
      {'t':11,'type':'tap','key':'skill-copy-file'},{'t':13,'type':'mark','name':'skill-copied'},
      {'t':14,'type':'tap','key':'skill-toggle-0'},{'t':18,'type':'mark','name':'skill-disabled'},
      {'t':19,'type':'tap','key':'skill-toggle-0'},{'t':23,'type':'mark','name':'skill-enabled'},
      {'t':24,'type':'tap','key':'skill-check-all'},{'t':28,'type':'mark','name':'skill-checked'},
      {'t':29,'type':'tap','key':'skill-add'},{'t':32,'type':'tap','key':'skill-search'},{'t':32.2,'paste':'中文技能 search'},
      {'t':34,'type':'tap','key':'skill-search-submit'},{'t':38,'type':'mark','name':'skill-search-results'},
      {'t':39,'type':'tap','key':'skill-install-0'},{'t':46,'type':'mark','name':'skill-install-failed'},
      {'t':48,'type':'tap','key':'skill-search'},{'t':48.2,'type':'key','name':'a','cmd':True},{'t':48.4,'type':'key','name':'c','cmd':True},{'t':50,'type':'mark','name':'skill-query-retained'},
      {'t':52,'type':'tap','key':'settings-close'},{'t':55,'type':'mark','name':'skills-closed'}]
    script=work/'actions.json';script.write_text(json.dumps({'events':events}),encoding='utf8');env=dict(os.environ)
    for key in list(env):
      if key.upper().startswith(('PI_','XDG_','WEBVIEW2_')) or any(word in key.upper() for word in ['API_KEY','TOKEN','SECRET','PASSWORD','CREDENTIAL','ELECTRON_RUN_AS_NODE']):env.pop(key,None)
    env.pop('NODE_PATH',None);env.pop('NODE_OPTIONS',None);env.update(HOME=str(home),USERPROFILE=str(home),APPDATA=str(home/'roaming'),LOCALAPPDATA=str(home/'local'),PI_CODING_AGENT_DIR=str(agent),PI_OFFLINE='1',PI_TELEMETRY='0',PI_NATIVE_CWD=str(project),SKILLS_API_URL=f'http://127.0.0.1:{server.server_port}',npm_config_offline='true',npm_config_cache=str(work/'npm-cache'))
    launch=binary
    if binary in [ROOT/'native/target/debug/rust-pi.exe',ROOT/'native/target/release/rust-pi.exe']:
      env.update(PI_NATIVE_ROOT=str(ROOT),PI_NATIVE_NODE=subprocess.check_output(['where.exe','node'],text=True).splitlines()[0]);launch=work/'rust-pi.exe';shutil.copy2(binary,launch)
      for dll in binary.parent.glob('*.dll'):shutil.copy2(dll,launch.parent/dll.name)
    log=output/f'{size}-skills.log'
    try:
      with log.open('w',encoding='utf8') as handle:
        process=subprocess.Popen([str(launch),'--window-script',str(script),'--size',size],cwd=project,env=env,stdout=handle,stderr=subprocess.STDOUT)
        try:
          for marker in ['skill-detail','skill-copied','skill-disabled','skill-enabled','skill-checked','skill-search-results','skill-install-failed','skill-query-retained','skills-closed']:
            resources.wait_for(process,log,marker);saved=skill.read_text(encoding='utf8');assert 'fixture-unknown: retained' in saved and saved.endswith('中文技能正文🙂。\n'),saved
            if marker=='skill-copied':assert helpers.clipboard_text()==str(skill)
            if marker=='skill-disabled':assert 'disable-model-invocation: true' in saved,saved
            if marker=='skill-enabled':assert 'disable-model-invocation: true' not in saved,saved
            if marker in ['skill-search-results','skill-install-failed','skill-query-retained']:assert Search.queries==['中文技能 search'],Search.queries
            if marker=='skill-install-failed':
              npm_logs=''.join(path.read_text(encoding='utf8',errors='replace') for path in (work/'npm-cache/_logs').glob('*.log'));assert 'ENOTCACHED' in npm_logs,npm_logs
            if marker=='skill-query-retained':assert helpers.clipboard_text()=='中文技能 search'
            resources.helpers.capture_native(process,output/f'{size}-{marker}.png');print(json.dumps({'size':size,'step':marker}),flush=True)
          samples=resources.helpers.sample([process.pid],samples=1);details=(samples[0] if isinstance(samples,list) else samples)['detail'];assert not any('msedgewebview2' in str(item).lower() for item in details)
        except Exception:
          if process.poll() is None:resources.helpers.capture_native(process,output/f'{size}-failure.png')
          print('Retained fixture: '+str(work),flush=True);raise
        finally:resources.helpers.close_window(process)
      if reference:
        electron=resources.helpers.Electron(dict(env,PI_COMPARE_THEME='light'),work)
        try:
          width,height=map(int,size.split('x'));electron.command('resize',width=width,height=height);electron.command('general-open');electron.command('skills-manage-open');electron.command('capture',path=str(output/f'{size}-electron-skill-detail.png'));electron.command('skills-manage-add',query='中文技能 search');electron.command('capture',path=str(output/f'{size}-electron-skill-search.png'));print(json.dumps({'reference':'Electron','size':size,'skills':'passed'}),flush=True)
        finally:electron.close()
      print(json.dumps({'size':size,'passed':['catalog-detail','path-clipboard','toggle-unknown-frontmatter-retained','local-update-check','search-via-existing-api','offline-install-failure','query-retained','no-browser'],'workspace':str(work)},ensure_ascii=False),flush=True)
    finally:server.shutdown()

if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--native-exe',type=lambda value:Path(value).resolve(),default=ROOT/'native/target/debug/rust-pi.exe');p.add_argument('--output',type=lambda value:Path(value).resolve(),default=ROOT/'artifacts/native-validation/skills');p.add_argument('--size',default='900x650');p.add_argument('--reference',action='store_true');args=p.parse_args();args.output.mkdir(parents=True,exist_ok=True);run(args.native_exe,args.output,args.size,args.reference)

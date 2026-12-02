import argparse
import ctypes
import http.server
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import tempfile
import threading
import time
from urllib.parse import urlsplit

ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('skill_install_helpers',ROOT/'tests/native-plugin-registry-window.py')
helpers=importlib.util.module_from_spec(spec);spec.loader.exec_module(helpers)
resources=helpers.resources
NAME='native-install-success'
SOURCE='pi-native-fixture/skills'


def git(repo,*args):
    return subprocess.check_output(['git','-C',str(repo),*args],text=True,encoding='utf8',stderr=subprocess.PIPE).strip()


def commit(repo,text):
    (repo/'skills'/NAME/'SKILL.md').write_text('---\nname: '+NAME+'\ndescription: Native actual CLI installation\n---\n'+text+'\n',encoding='utf8')
    git(repo,'add','.');git(repo,'-c','user.name=Fixture','-c','user.email=fixture@localhost','commit','-m',text)


class Server(http.server.BaseHTTPRequestHandler):
    def log_message(self,*args):pass
    def do_GET(self):
        state=self.server.state;path=urlsplit(self.path).path;state['requests'].append({'path':path,'fail':state['fail']})
        status=200
        if path.startswith('/api/search'):
            value={'skills':[{'id':SOURCE+'/'+NAME,'source':SOURCE,'name':NAME,'installs':23}]}
        elif path.startswith('/github'):
            if state['fail']:
                status=503;value={'error':'fixture unavailable'}
            elif '/git/trees/' in path:
                tree=[]
                for line in git(state['repo'],'ls-tree','-r','-t','HEAD').splitlines():
                    metadata,name=line.split('\t',1);mode,kind,sha=metadata.split();tree.append({'path':name,'type':kind,'sha':sha})
                value={'sha':git(state['repo'],'rev-parse','HEAD^{tree}'),'tree':tree}
            else:value={'private':True,'full_name':SOURCE,'default_branch':'main'}
        else:status=404;value={'error':'not found'}
        data=json.dumps(value).encode();self.send_response(status);self.send_header('Content-Type','application/json');self.send_header('Content-Length',str(len(data)));self.end_headers();self.wfile.write(data)


def scroll(ui,process,delta):
    resources.helpers.position_native_window(process)
    rect=ui.command(role='Window',name='设置')['rect'];user=ctypes.windll.user32;user.SetCursorPos(round(rect[0]+rect[2]*.75),round(rect[1]+rect[3]*.65));time.sleep(.1);user.mouse_event(0x0800,0,0,delta,0);time.sleep(.4)


def click_check(ui,process):
    resources.helpers.position_native_window(process)
    rect=ui.command(role='Button',name='检查',enabled=True)['rect'];user=ctypes.windll.user32;user.SetCursorPos(round(rect[0]+rect[2]/2),round(rect[1]+rect[3]/2));time.sleep(.1);user.mouse_event(2,0,0,0,0);user.mouse_event(4,0,0,0,0)

def run(binary,cli,size,output,reference=False):
    work=Path(tempfile.mkdtemp(prefix='pi-native-skill-install-'));project,agent,home,repo=work/'中文项目',work/'agent',work/'home',work/'repository'
    for path in [project,home/'roaming',home/'local',repo/'skills'/NAME]:path.mkdir(parents=True,exist_ok=True)
    resources.helpers.fixture(agent,project,9)
    import _winapi
    _winapi.CreateJunction(str(cli/'node_modules'),str(project/'node_modules'))
    git(repo,'init','-b','main');commit(repo,'VERSION_ONE')
    (agent/'native-ui.json').write_text('{"version":1,"theme":"light","locale":"zh-CN"}',encoding='utf8')
    server=http.server.ThreadingHTTPServer(('127.0.0.1',0),Server);server.state={'repo':repo,'fail':False,'requests':[]};threading.Thread(target=server.serve_forever,daemon=True).start();base='http://127.0.0.1:'+str(server.server_port)
    env=dict(os.environ)
    for name in list(env):
        if name.upper().startswith(('PI_','XDG_','WEBVIEW2_','GIT_CONFIG_')) or any(word in name.upper() for word in ['API_KEY','TOKEN','SECRET','PASSWORD','CREDENTIAL','ELECTRON_RUN_AS_NODE']):env.pop(name,None)
    env.pop('NODE_PATH',None);env.pop('NODE_OPTIONS',None)
    env.update(HOME=str(home),USERPROFILE=str(home),APPDATA=str(home/'roaming'),LOCALAPPDATA=str(home/'local'),PI_CODING_AGENT_DIR=str(agent),PI_NATIVE_CWD=str(project),PI_OFFLINE='1',PI_TELEMETRY='0',SKILLS_API_URL=base,PI_NATIVE_SKILLS_FIXTURE_URL=base,NODE_OPTIONS='--import="'+(ROOT/'tests/fixtures/native-skills-preload.mjs').as_uri()+'"',npm_config_prefix=str(cli),npm_config_offline='true',npm_config_audit='false',npm_config_fund='false',DO_NOT_TRACK='1',DISABLE_TELEMETRY='1',GIT_TERMINAL_PROMPT='0',GIT_CONFIG_COUNT='1',GIT_CONFIG_KEY_0='url.'+repo.as_uri()+'.insteadOf',GIT_CONFIG_VALUE_0='https://github.com/'+SOURCE+'.git')
    installed=home/'.agents/skills'/NAME/'SKILL.md';lock=home/'.agents/.skill-lock.json'
    process=None;ui=None;electron=None
    try:
        with (output/(size+'-install.log')).open('w',encoding='utf8') as log:
            process=subprocess.Popen([str(binary),'--size',size],cwd=project,env=env,stdout=log,stderr=subprocess.STDOUT);ui=helpers.helpers.NativeUi(process);time.sleep(4)
            ui.command('invoke',role='Button',name='设置');ui.command('invoke',role='TabItem',name='技能');ui.command(contains='项目技能未加载');ui.command(name='0 技能');ui.command('invoke',role='Button',name='添加技能',enabled=True)
            subprocess.run(['powershell.exe','-NoProfile','-Command','Set-Clipboard -Value $env:PI_SKILL_SEARCH'],env=dict(os.environ,PI_SKILL_SEARCH='actual cli fixture'),check=True,creationflags=subprocess.CREATE_NO_WINDOW);ui.command('focus',role='Edit',name='搜索',minX=400,enabled=True);user=ctypes.windll.user32;user.keybd_event(0x11,0,0,0);user.keybd_event(0x56,0,0,0);user.keybd_event(0x56,0,2,0);user.keybd_event(0x11,0,2,0);time.sleep(.2);ui.command('invoke',role='Button',name='搜索',enabled=True);ui.command('invoke',role='Button',name='安装',enabled=True)
            helpers.until(lambda:installed.exists() and 'VERSION_ONE' in installed.read_text(encoding='utf8'),seconds=65)
            ui.command('invoke',role='Button',name=NAME,enabled=True)
            assert lock.exists();before=json.loads(lock.read_text(encoding='utf8'));assert before['skills'][NAME]['source']==SOURCE,before
            resources.helpers.capture_native(process,output/(size+'-installed.png'))
            commit(repo,'VERSION_TWO');scroll(ui,process,-1440);ui.command('invoke',role='Button',name='检查',enabled=True);time.sleep(.8);ui.command(role='Button',name='检查更新',enabled=True);scroll(ui,process,-1440);ui.command('invoke',role='Button',name='更新',enabled=True)
            helpers.until(lambda:'VERSION_TWO' in installed.read_text(encoding='utf8'),seconds=65);time.sleep(.8);scroll(ui,process,-1440);ui.command(role='Button',name='检查',enabled=True)
            after=json.loads(lock.read_text(encoding='utf8'));assert after['skills'][NAME]['skillFolderHash']!=before['skills'][NAME]['skillFolderHash'],after
            resources.helpers.capture_native(process,output/(size+'-updated.png'))
            server.state['fail']=True;click_check(ui,process);helpers.until(lambda:any(item['fail'] and '/git/trees/' in item['path'] for item in server.state['requests']),seconds=15);ui.command(role='Button',name='检查更新',enabled=True);scroll(ui,process,-1440);ui.command(contains='503');assert 'VERSION_TWO' in installed.read_text(encoding='utf8');resources.helpers.capture_native(process,output/(size+'-check-error.png'))
            server.state['fail']=False;click_check(ui,process);time.sleep(.8);ui.command(role='Button',name='检查更新',enabled=True);scroll(ui,process,-1440);ui.command(name='已是最新');resources.helpers.capture_native(process,output/(size+'-retry.png'))
            assert len([path for path in server.state['requests'] if path['path'].startswith('/api/search')])==1,server.state['requests']
            if reference:
                ui.close();ui=None;resources.helpers.close_window(process);process=None
                refhome,refagent=work/'reference-home',work/'reference-agent'
                for path in [refhome/'roaming',refhome/'local']:path.mkdir(parents=True,exist_ok=True)
                resources.helpers.fixture(refagent,project,9)
                reference_env=dict(env,HOME=str(refhome),USERPROFILE=str(refhome),APPDATA=str(refhome/'roaming'),LOCALAPPDATA=str(refhome/'local'),PI_CODING_AGENT_DIR=str(refagent),PI_COMPARE_CWD=str(project))
                refinstalled=refhome/'.agents/skills'/NAME/'SKILL.md';reflock=refhome/'.agents/.skill-lock.json'
                electron=resources.helpers.Electron(reference_env,work);width,height=map(int,size.split('x'));electron.command('resize',width=width,height=height);electron.command('settings-nav-open');electron.command('settings-nav-section',label='技能')
                electron.command('skill-install',action='search',query='actual cli fixture');electron.command('skill-install',label='安装');helpers.until(lambda:refinstalled.exists() and 'VERSION_TWO' in refinstalled.read_text(encoding='utf8'),seconds=65);electron.command('skill-install',action='select',name=NAME);old=json.loads(reflock.read_text(encoding='utf8'));electron.command('capture',path=str(output/(size+'-electron-installed.png')))
                commit(repo,'VERSION_REFERENCE_THREE');electron.command('skill-install',label='检查');electron.command('skill-install',label='更新');helpers.until(lambda:'VERSION_REFERENCE_THREE' in refinstalled.read_text(encoding='utf8'),seconds=65);helpers.until(lambda:json.loads(reflock.read_text(encoding='utf8'))['skills'][NAME]['skillFolderHash']!=old['skills'][NAME]['skillFolderHash']);electron.command('capture',path=str(output/(size+'-electron-updated.png')))
                server.state['fail']=True;electron.command('skill-install',label='检查',contains='503');assert 'VERSION_REFERENCE_THREE' in refinstalled.read_text(encoding='utf8');electron.command('capture',path=str(output/(size+'-electron-check-error.png')))
                server.state['fail']=False;electron.command('skill-install',label='检查',contains='已是最新');electron.command('capture',path=str(output/(size+'-electron-retry.png')));electron.close();electron=None
            print(json.dumps({'size':size,'cli':'skills 1.10.0','passed':['real-npx-skills-install','local-git-remote','real-cli-update','lock-hash-changed','503-keeps-installed','retry'],'fixture':str(work)},ensure_ascii=False),flush=True)
    except Exception:
        print('Retained fixture: '+str(work),flush=True)
        if process is not None and process.poll() is None:resources.helpers.capture_native(process,output/(size+'-failure.png'))
        raise
    finally:
        (work/'requests.json').write_text(json.dumps(server.state['requests'],ensure_ascii=False,indent=2),encoding='utf8')
        if electron:
            if electron.process.poll() is None:
                try:electron.command('capture',path=str(output/(size+'-electron-failure.png')))
                except Exception:pass
            electron.close()
        if ui:ui.close()
        if process is not None:resources.helpers.close_window(process)
        server.shutdown();server.server_close()
        (project/'node_modules').rmdir()


if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--native-exe',type=lambda value:Path(value).resolve(),default=ROOT/'release/rust-pi/Rust Pi.exe');parser.add_argument('--skills-cli',type=lambda value:Path(value).resolve(),required=True);parser.add_argument('--size',default='900x650');parser.add_argument('--reference',action='store_true');parser.add_argument('--output',type=lambda value:Path(value).resolve(),default=ROOT/'artifacts/native-validation/skill-install');args=parser.parse_args();args.output.mkdir(parents=True,exist_ok=True);run(args.native_exe,args.skills_cli,args.size,args.output,args.reference)

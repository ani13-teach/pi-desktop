import argparse
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import tempfile
import time

ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('resources',ROOT/'tests/native-resource-window.py')
resources=importlib.util.module_from_spec(spec)
spec.loader.exec_module(resources)

def run(binary,output,size,reference=False):
    work=Path(tempfile.mkdtemp(prefix='pi-native-terminal-'))
    project=work/'中文项目'
    agent=work/'agent'
    home=work/'home'
    for path in [project,agent,home/'roaming',home/'local']:
        path.mkdir(parents=True,exist_ok=True)
    (agent/'settings.json').write_text(json.dumps({'packages':[]}),encoding='utf8')
    # This child exercises ANSI colors, Chinese output, cursor moves and shell lifetime.
    (project/'fixture.cjs').write_text("const fs=require('node:fs');fs.appendFileSync('runs.txt','run\\n');fs.writeFileSync('child.pid',String(process.pid));process.stdout.write('\\x1b[31m红色终端正常\\x1b[0m\\r\\n');process.stdout.write('line before move\\r\\n\\x1b[2;3HMOVED');setInterval(()=>{},1000);",encoding='utf8')
    events=[
        {'t':4,'type':'tap','key':'open-terminal'},
        {'t':8,'type':'tap','key':'terminal-input'},
        {'t':8.5,'paste':'node fixture.cjs'},
        {'t':9,'type':'key','name':'Enter'},
        {'t':12,'type':'mark','name':'terminal-output'},
        {'t':13,'type':'tap','key':'hide-workspace'},
        {'t':15,'type':'mark','name':'terminal-hidden'},
        {'t':16,'type':'tap','key':'open-terminal'},
        {'t':18,'type':'mark','name':'terminal-restored'},
        {'t':19,'type':'tap','key':'restart-terminal'},
        {'t':23,'type':'tap','key':'terminal-input'},
        {'t':23.5,'paste':'echo 中文输入正常>输入结果.txt'},
        {'t':24,'type':'key','name':'Enter'},
        {'t':27,'type':'mark','name':'terminal-restarted'},
        {'t':28,'type':'tap','key':'terminal-input'},
        {'t':28.5,'paste':'echo HISTORY>>history.txt'},
        {'t':29,'type':'key','name':'Enter'},
        {'t':30,'type':'key','name':'ArrowUp'},
        {'t':30.5,'type':'key','name':'Enter'},
        {'t':33,'type':'mark','name':'terminal-history'},
        {'t':34,'type':'tap','key':'terminal-input'},
        {'t':34.5,'paste':'node fixture.cjs'},
        {'t':35,'type':'key','name':'Enter'},
        {'t':37,'type':'mark','name':'terminal-running'},
        {'t':38,'type':'key','name':'c','ctrl':True,'cmd':True},
        {'t':39,'type':'key','name':'Enter'},
        {'t':40,'paste':'echo INTERRUPTED>interrupted.txt'},
        {'t':41,'type':'key','name':'Enter'},
        {'t':44,'type':'mark','name':'terminal-interrupted'},
        {'t':45,'type':'tap','key':'close-terminal-0'},
        {'t':48,'type':'mark','name':'terminal-closed'},
    ]
    script=work/'actions.json'
    script.write_text(json.dumps({'events':events},ensure_ascii=False),encoding='utf8')
    env=dict(os.environ)
    for key in list(env):
        if key.upper().startswith(('PI_','XDG_')) or any(word in key.upper() for word in ['API_KEY','TOKEN','SECRET','PASSWORD','CREDENTIAL','ELECTRON_RUN_AS_NODE']):
            env.pop(key,None)
    env.pop('NODE_PATH',None)
    env.pop('NODE_OPTIONS',None)
    env.update(HOME=str(home),USERPROFILE=str(home),APPDATA=str(home/'roaming'),LOCALAPPDATA=str(home/'local'),PI_CODING_AGENT_DIR=str(agent),PI_OFFLINE='1',PI_TELEMETRY='0',PI_NATIVE_CWD=str(project),PI_NATIVE_THEME='light')
    if binary in [ROOT/'native/target/debug/rust-pi.exe',ROOT/'native/target/release/rust-pi.exe']:
        env.update(PI_NATIVE_ROOT=str(ROOT),PI_NATIVE_NODE=subprocess.check_output(['where.exe','node'],text=True).splitlines()[0])
    log=output/f'{size}-terminal.log'
    child=None
    with log.open('w',encoding='utf8') as handle:
        process=subprocess.Popen([str(binary),'--window-script',str(script),'--size',size],cwd=project,env=env,stdout=handle,stderr=subprocess.STDOUT)
        try:
            for marker in ['terminal-output','terminal-hidden','terminal-restored','terminal-restarted','terminal-history','terminal-running','terminal-interrupted','terminal-closed']:
                resources.wait_for(process,log,marker)
                resources.helpers.capture_native(process,output/f'{size}-{marker}.png')
                if marker=='terminal-output':
                    assert (project/'runs.txt').read_text(encoding='utf8').splitlines()==['run']
                    child=int((project/'child.pid').read_text())
                if marker=='terminal-restored':
                    assert (project/'runs.txt').read_text(encoding='utf8').splitlines()==['run'],'Hiding created a replacement shell'
                if marker=='terminal-restarted':
                    assert (project/'输入结果.txt').exists(),'Chinese command did not execute'
                    alive=subprocess.run(['powershell.exe','-NoProfile','-Command',f'if(Get-Process -Id {child} -ErrorAction SilentlyContinue){{exit 1}}'],capture_output=True)
                    assert alive.returncode==0,'Restart leaked terminal child'
                if marker=='terminal-running':
                    child=int((project/'child.pid').read_text())
                if marker=='terminal-interrupted':
                    assert (project/'interrupted.txt').exists(),'Ctrl+C did not return to the shell'
                    alive=subprocess.run(['powershell.exe','-NoProfile','-Command',f'if(Get-Process -Id {child} -ErrorAction SilentlyContinue){{exit 1}}'],capture_output=True)
                    assert alive.returncode==0,'Ctrl+C left fixture running'
                if marker=='terminal-history':
                    assert (project/'history.txt').read_text().splitlines()==['HISTORY','HISTORY'],'History key did not repeat command'
            print(json.dumps({'size':size,'passed':['pty-command','chinese-input','hide-preserves-shell','restart-cleans-child','history-key','ctrl-c-interrupt','close-tab'],'workspace':str(work)},ensure_ascii=False),flush=True)
        except Exception:
            if process.poll() is None:
                try:
                    resources.helpers.capture_native(process,output/f'{size}-failure.png')
                except Exception as capture_error:
                    print(str(capture_error),flush=True)
            print('Retained fixture: '+str(work),flush=True)
            raise
        finally:
            resources.helpers.close_window(process)
    if reference:
        electron=resources.helpers.Electron(env,work)
        try:
            width,height=map(int,size.split('x'))
            electron.command('resize',width=width,height=height)
            electron.command('terminal-open')
            electron.command('terminal-input',message="node -e \"process.stdout.write('\\x1b[31m红色终端正常\\x1b[0m\\r\\n');require('fs').writeFileSync('reference.txt','ok')\"")
            deadline=time.monotonic()+15
            while not (project/'reference.txt').exists():
                if time.monotonic()>deadline:
                    electron.command('capture',path=str(output/f'{size}-reference-failure.png'))
                    raise RuntimeError('Original terminal command did not complete')
                time.sleep(0.1)
            electron.command('capture',path=str(output/f'{size}-terminal-electron.png'))
            print(json.dumps({'reference':'Electron','size':size,'command':'passed'}),flush=True)
        finally:
            electron.close()

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--native-exe',type=lambda v:Path(v).resolve(),default=ROOT/'native/target/release/rust-pi.exe')
    parser.add_argument('--reference',action='store_true')
    parser.add_argument('--size',default='1100x650')
    parser.add_argument('--output',type=lambda v:Path(v).resolve(),default=ROOT/'artifacts/native-validation/terminal')
    args=parser.parse_args()
    args.output.mkdir(parents=True,exist_ok=True)
    run(args.native_exe,args.output,args.size,args.reference)

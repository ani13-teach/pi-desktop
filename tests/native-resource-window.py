import argparse
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import shutil
import tempfile
import time

ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('native_compare',ROOT/'tests/native-memory-compare.py')
helpers=importlib.util.module_from_spec(spec)
spec.loader.exec_module(helpers)


def wait_for(process,log,marker,timeout=45):
    end=time.monotonic()+timeout
    while time.monotonic()<end:
        text=log.read_text(encoding='utf8',errors='replace') if log.exists() else ''
        if process.poll() is not None:
            raise RuntimeError(f'Native app exited ({process.returncode}): {text}')
        if 'panicked' in text or 'rune-script-error' in text:
            raise RuntimeError(text)
        if f'rune-mark {marker} ' in text:
            time.sleep(0.25)
            return
        time.sleep(0.1)
    raise RuntimeError(f'Window step {marker} timed out: {text}')


def run(binary,output,size):
    work=Path(tempfile.mkdtemp(prefix='pi-native-resources-'))
    project=work/'project'
    agent=work/'agent'
    home=work/'home'
    for path in [project/'资料',project/'.agents'/'skills'/'project-fixture',agent/'skills'/'fixture',agent/'agents',home/'roaming',home/'local']:
        path.mkdir(parents=True,exist_ok=True)
    (project/'资料'/'说明.txt').write_text('中文文件浏览正常。\nRune reads text through the existing backend.\n',encoding='utf8')
    (project/'.agents'/'skills'/'project-fixture'/'SKILL.md').write_text('---\nname: project-fixture\ndescription: Project trust fixture\n---\nRead text files.\n',encoding='utf8')
    (agent/'settings.json').write_text(json.dumps({'packages':[]}),encoding='utf8')
    skill=agent/'skills'/'fixture'/'SKILL.md'
    skill.write_text('---\nname: fixture\ndescription: Native resource fixture\n---\nRead local project files.\n',encoding='utf8')
    (agent/'agents'/'fixture.md').write_text('---\nname: fixture\ndescription: Native agent fixture\n---\nInspect local files.\n',encoding='utf8')
    secret='native-window-preserved-secret'
    mcp=agent/'mcp.json'
    mcp.write_text(json.dumps({'mcpServers':{'fixture':{'command':'node','args':['fixture.js'],'env':{'TOKEN':secret}}}}),encoding='utf8')
    events=[
        {'t':4,'type':'tap','key':str(project)+'/资料'},
        {'t':5,'type':'tap','key':str(project)+'/资料/说明.txt'},
        {'t':7,'type':'mark','name':'file-open'},
        {'t':9,'type':'tap','key':'close-file'},
        {'t':10,'type':'tap','key':'skills-settings'},
        {'t':13,'type':'mark','name':'skills-open'},
        {'t':15,'type':'tap','key':'skill-toggle-0'},
        {'t':17,'type':'mark','name':'skill-saved'},
        {'t':18,'type':'tap','key':'settings-tab-agents'},
        {'t':21,'type':'mark','name':'agents-open'},
        {'t':22,'type':'tap','key':'settings-tab-mcp'},
        {'t':25,'type':'mark','name':'mcp-open'},
        {'t':26.5,'type':'wheel','key':'mcp-detail-scroll','dy':-4000},
        {'t':27,'type':'tap','key':'mcp-enabled'},
        {'t':28,'type':'tap','key':'mcp-save'},
        {'t':30,'type':'mark','name':'mcp-saved'},
        {'t':31,'type':'tap','key':'settings-tab-skills'},
        {'t':33,'type':'tap','key':'project-trust'},
        {'t':35,'type':'mark','name':'trust-confirm'},
        {'t':36,'type':'tap','key':'confirm-trust'},
        {'t':39,'type':'mark','name':'project-trusted'},
    ]
    script=work/'actions.json'
    script.write_text(json.dumps({'events':events}),encoding='utf8')
    env=dict(os.environ)
    for key in list(env):
        if key.upper().startswith(('PI_','XDG_')) or any(word in key.upper() for word in ['API_KEY','TOKEN','SECRET','PASSWORD','CREDENTIAL','ELECTRON_RUN_AS_NODE']):
            env.pop(key,None)
    env.pop('NODE_PATH',None)
    env.pop('NODE_OPTIONS',None)
    env.update(HOME=str(home),USERPROFILE=str(home),APPDATA=str(home/'roaming'),LOCALAPPDATA=str(home/'local'),PI_CODING_AGENT_DIR=str(agent),PI_OFFLINE='1',PI_TELEMETRY='0',PI_NATIVE_CWD=str(project),PI_NATIVE_THEME='light')
    if binary in [ROOT/'native/target/release/rust-pi.exe',ROOT/'native/target/debug/rust-pi.exe']:
        env.update(PI_NATIVE_ROOT=str(ROOT),PI_NATIVE_NODE=subprocess.check_output(['where.exe','node'],text=True).splitlines()[0])
    log=output/f'{size}-resources.log'
    with log.open('w',encoding='utf8') as handle:
        process=subprocess.Popen([str(binary),'--window-script',str(script),'--size',size],cwd=project,env=env,stdout=handle,stderr=subprocess.STDOUT)
        try:
            for marker in ['file-open','skills-open','skill-saved','agents-open','mcp-open','mcp-saved','trust-confirm','project-trusted']:
                wait_for(process,log,marker)
                helpers.capture_native(process,output/f'{size}-{marker}.png')
                if marker=='skill-saved':
                    assert 'disable-model-invocation: true' in skill.read_text(encoding='utf8'),'Skill toggle did not persist'
                if marker=='mcp-saved':
                    config=json.loads(mcp.read_text(encoding='utf8'))['mcpServers']['fixture']
                    assert config['enabled'] is False,'MCP toggle did not persist'
                    assert config['env']['TOKEN']==secret,'MCP toggle changed credentials'
                    assert config['args']==['fixture.js'],'MCP toggle changed hidden arguments'
                if marker=='trust-confirm':
                    assert not (agent/'trust.json').exists(),'Project trusted before confirmation'
                if marker=='project-trusted':
                    assert (agent/'trust.json').exists(),'Project trust did not persist'
                    trust=json.loads((agent/'trust.json').read_text(encoding='utf8'))
                    assert str(project).lower().replace('\\','/') in json.dumps(trust,ensure_ascii=False).lower().replace('\\\\','/'),'Project missing from trust store'
            assert secret not in log.read_text(encoding='utf8')
            print(json.dumps({'size':size,'passed':['file-tree','text-preview','skills-save','agents-list','mcp-save','credential-preservation','explicit-project-trust'],'workspace':str(work)}),flush=True)
        except Exception:
            helpers.capture_native(process,output/f'{size}-failure.png')
            print('Retained fixture: '+str(work),flush=True)
            raise
        finally:
            helpers.close_window(process)


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--native-exe',type=lambda value:Path(value).resolve(),default=ROOT/'native/target/release/rust-pi.exe')
    parser.add_argument('--portable',action='store_true')
    parser.add_argument('--size',default='1100x650')
    parser.add_argument('--output',type=lambda value:Path(value).resolve(),default=ROOT/'artifacts/native-validation/resources')
    args=parser.parse_args()
    args.output.mkdir(parents=True,exist_ok=True)
    binary=args.native_exe
    if args.portable:
        destination=Path(tempfile.mkdtemp(prefix="pi-native-portable-"))/"app"
        def copy_local(source,target):
            try:
                os.link(Path(source).resolve(),target)
                return target
            except OSError:
                return shutil.copy2(source,target)
        shutil.copytree(binary.parent,destination,copy_function=copy_local)
        binary=destination/binary.name
        assert ROOT not in binary.parents
        print("Portable runtime: "+str(binary),flush=True)
    try:
        run(binary,args.output,args.size)
    finally:
        if args.portable:
            shutil.rmtree(destination)
            destination.parent.rmdir()

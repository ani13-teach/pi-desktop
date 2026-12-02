import argparse,importlib.util,json,os,shutil,subprocess,tempfile,time
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('branding_helpers',ROOT/'tests/native-tray-window.py');helpers=importlib.util.module_from_spec(spec);spec.loader.exec_module(helpers);resources=helpers.resources
NAME='pi-desktop'
THEMES=['auto','light','dark','mist','rose','pine']
SECTIONS=[('general','settings.general'),('models','common.models'),('skills','common.skills'),('agents','common.agents'),('plugins','common.plugins'),('mcp','mcp.title'),('automode','common.autoMode')]
MESSAGES=json.loads((ROOT/'native/resources/locales.json').read_text(encoding='utf8'))

def isolated(work,locale,theme):
    project,agent,home=work/'project',work/'agent',work/'home'
    for p in [project,agent,home/'roaming',home/'local']:p.mkdir(parents=True,exist_ok=True)
    (agent/'settings.json').write_text(json.dumps({'packages':[]}),encoding='utf8');(agent/'native-ui.json').write_text(json.dumps({'version':1,'locale':locale,'theme':theme,'soundEnabled':False}),encoding='utf8')
    env=dict(os.environ)
    for key in list(env):
        if key.upper().startswith(('PI_','XDG_','WEBVIEW2_')) or any(word in key.upper() for word in ['API_KEY','TOKEN','SECRET','PASSWORD','CREDENTIAL','ELECTRON_RUN_AS_NODE']):env.pop(key,None)
    env.pop('NODE_OPTIONS',None);env.pop('NODE_PATH',None);env.update(HOME=str(home),USERPROFILE=str(home),APPDATA=str(home/'roaming'),LOCALAPPDATA=str(home/'local'),PI_CODING_AGENT_DIR=str(agent),PI_NATIVE_CWD=str(project),PI_OFFLINE='1',PI_TELEMETRY='0',PI_COMPARE_THEME=theme,PI_COMPARE_LOCALE=locale)
    return project,env

def run(binary,output,size,theme,sections,reference):
    for locale in ['en','zh-CN','zh-TW']:
        work=Path(tempfile.mkdtemp(prefix='pi-native-branding-'));project,env=isolated(work,locale,theme);messages=MESSAGES[locale]['messages'];prefix=f'{size}-{theme}-{locale}';launch=binary
        if binary in [ROOT/'native/target/debug/rust-pi.exe',ROOT/'native/target/release/rust-pi.exe']:
            env.update(PI_NATIVE_ROOT=str(ROOT),PI_NATIVE_NODE=subprocess.check_output(['where.exe','node'],text=True).splitlines()[0]);launch=work/'rust-pi.exe';shutil.copy2(binary,launch)
            for dll in binary.parent.glob('*.dll'):shutil.copy2(dll,work/dll.name)
        with (output/f'{prefix}.log').open('w',encoding='utf8') as log:
            process=subprocess.Popen([str(launch),'--size',size],cwd=project,env=env,stdout=log,stderr=subprocess.STDOUT);ui=helpers.helpers.NativeUi(process)
            try:
                ui.command(role='Text',name=NAME);resources.helpers.position_native_window(process);ui.command(role='Text',name=NAME,minX=400)
                roots=helpers.windows(process.pid);main=helpers.until(lambda:next((row[0] for row in helpers.windows(process.pid) if row[1]==NAME and not helpers.is_popup(row)),None));assert helpers.user.SendMessageW(main,0x7f,0,0),'Original main icon missing';assert not any(row[1] in ['Rust Pi','Pi Desktop','rust-pi'] for row in roots)
                texts=ui.command('snapshot',role='Text',pattern='rust-pi|pi-desktop|Pi Desktop|Rust Pi')['items'];assert len([row for row in texts if row['name']==NAME])>=2,texts;assert not any(old in row['name'] for row in texts for old in ['Rust Pi','Pi Desktop','rust-pi'])
                time.sleep(.25);resources.helpers.capture_native(process,output/f'{prefix}-home.png')
                if sections:
                    ui.command('invoke',role='Button',name=messages['common.settings'])
                    for section,key in SECTIONS:
                        ui.command('invoke',role='TabItem',name=messages[key]);time.sleep(.6);ui.command(role='TabItem',name=messages[key]);resources.helpers.capture_native(process,output/f'{prefix}-{section}.png')
                print(json.dumps({'locale':locale,'theme':theme,'size':size,'name':NAME,'icon':True,'sections':[item[0]for item in SECTIONS]if sections else[],'fixture':str(work)},ensure_ascii=False),flush=True)
            except Exception:
                resources.helpers.capture_native(process,output/f'{prefix}-failure.png');print('Retained fixture: '+str(work),flush=True);raise
            finally:ui.close();resources.helpers.close_window(process)
        if reference:
            _,ref_env=isolated(work/'reference',locale,theme);electron=resources.helpers.Electron(ref_env,work)
            try:
                width,height=map(int,size.split('x'));electron.command('resize',width=width,height=height);time.sleep(.3);electron.command('capture',path=str(output/f'{prefix}-electron-home.png'))
                if sections:
                    electron.command('settings-nav-open')
                    for section,key in SECTIONS:
                        electron.command('settings-nav-section',label=messages[key]);electron.command('capture',path=str(output/f'{prefix}-electron-{section}.png'))
                print(json.dumps({'reference':'Electron','locale':locale,'theme':theme,'size':size,'sections':sections}),flush=True)
            finally:electron.close()

if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--native-exe',type=lambda v:Path(v).resolve(),default=ROOT/'native/target/debug/rust-pi.exe');p.add_argument('--size',default='900x650');p.add_argument('--theme',choices=THEMES+['all'],default='light');p.add_argument('--sections',action='store_true');p.add_argument('--reference',action='store_true');p.add_argument('--output',type=lambda v:Path(v).resolve(),default=ROOT/'artifacts/native-validation/branding');a=p.parse_args();a.output.mkdir(parents=True,exist_ok=True)
    for theme in THEMES if a.theme=='all'else[a.theme]:run(a.native_exe,a.output,a.size,theme,a.sections,a.reference)

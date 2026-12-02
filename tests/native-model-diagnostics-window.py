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
import time
ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('diagnostic_helpers',ROOT/'tests/native-plugin-window.py');helpers=importlib.util.module_from_spec(spec);spec.loader.exec_module(helpers);resources=helpers.resources
class Server(http.server.BaseHTTPRequestHandler):
    calls=[]
    fail_discovery=False
    fail_test=False
    fail_catalog=False
    def log_message(self,*args):pass
    def do_GET(self):
      type(self).calls.append({'path':self.path,'headers':dict(self.headers)})
      if self.path=='/catalog':
        status=503 if type(self).fail_catalog else 200
        value={'memory-fixture':{'name':'Fixture catalog','models':{'fixture-model':{'id':'fixture-model','name':'Catalog model','reasoning':True,'modalities':{'input':['text','image']},'limit':{'context':200000,'output':8000},'cost':{'input':1.25,'output':5,'cache_read':.25,'cache_write':.5}}}}}
        self.send_response(status);self.send_header('Content-Type','application/json');self.end_headers();self.wfile.write(json.dumps(value).encode());return
      if type(self).fail_discovery:
        self.send_response(503);self.end_headers();self.wfile.write(b'fixture-discovery-503');return
      self.send_response(200);self.send_header('Content-Type','application/json');self.end_headers();self.wfile.write(json.dumps({'data':[{'id':'fixture-model','name':'Existing'},{'id':'discovered-model','name':'Discovered 中文模型'}]}).encode())
    def do_POST(self):
      body=json.loads(self.rfile.read(int(self.headers.get('Content-Length','0'))));type(self).calls.append({'path':self.path,'headers':dict(self.headers),'body':body})
      if type(self).fail_test:
        self.send_response(503);self.send_header('Content-Type','application/json');self.end_headers();self.wfile.write(b'{"error":{"message":"fixture-connection-503"}}');return
      self.send_response(200);self.send_header('Content-Type','text/event-stream');self.end_headers()
      for delta,reason in [({'content':'OK'},None),({},'stop')]:
        chunk={'id':'fixture','object':'chat.completion.chunk','created':int(time.time()),'model':body.get('model'),'choices':[{'index':0,'delta':delta,'finish_reason':reason}],'usage':{'prompt_tokens':4,'completion_tokens':1,'total_tokens':5}};self.wfile.write(('data: '+json.dumps(chunk)+'\n\n').encode())
      self.wfile.write(b'data: [DONE]\n\n');self.wfile.flush()

def run(binary,output,size,edges=False,reference=False,reference_only=False):
    work=Path(tempfile.mkdtemp(prefix='pi-native-model-diagnostics-'));project,agent,home=work/'中文项目',work/'agent',work/'home'
    for path in [project,home/'roaming',home/'local']:path.mkdir(parents=True,exist_ok=True)
    server=http.server.ThreadingHTTPServer(('127.0.0.1',0),Server);threading.Thread(target=server.serve_forever,daemon=True).start();resources.helpers.fixture(agent,project,server.server_port)
    models_file=agent/'models.json';config=json.loads(models_file.read_text(encoding='utf8'));config['providers']['memory-fixture']['headers']={'X-Provider':'dummy-provider-header'};config['providers']['memory-fixture']['models'][0]['custom']='retained';models_file.write_text(json.dumps(config),encoding='utf8');pref=agent/'native-ui.json';pref.write_text(json.dumps({'version':1,'theme':'light','locale':'zh-CN'}),encoding='utf8')
    events=[{'t':6,'type':'tap','key':'settings'},{'t':9,'type':'tap','key':'settings-tab-models'},{'t':12,'type':'wheel','key':'models-detail-scroll','dy':-4000},{'t':15,'type':'tap','key':'models-discover'},{'t':20,'type':'mark','name':'models-discovered'},
      {'t':22,'type':'wheel','key':'models-detail-scroll','dy':-4000},{'t':24,'type':'tap','key':'models-discovery-filter'},{'t':24.3,'paste':'discovered-model'},{'t':26,'type':'tap','key':'models-discovery-all'},{'t':28,'type':'tap','key':'models-discovery-add'},{'t':30,'type':'tap','key':'models-save'},{'t':34,'type':'mark','name':'models-discovery-added'},
      {'t':36,'type':'tap','key':'models-model-memory-fixture-0'},{'t':38,'type':'tap','key':'models-test'},{'t':45,'type':'mark','name':'models-tested'},
      {'t':47,'type':'wheel','key':'models-detail-scroll','dy':-4000},{'t':49,'type':'tap','key':'models-advanced'},{'t':51,'type':'wheel','key':'models-detail-scroll','dy':-4000},{'t':53,'type':'tap','key':'models-add-header'},{'t':55,'type':'wheel','key':'models-detail-scroll','dy':-4000},
      {'t':57,'type':'tap','key':'models-header-1-name'},{'t':57.3,'paste':'X-Model'},{'t':59,'type':'tap','key':'models-header-1-value'},{'t':59.3,'paste':'dummy-model-header'},{'t':62,'type':'mark','name':'models-header-hidden'},{'t':64,'type':'tap','key':'models-save'},{'t':68,'type':'mark','name':'models-header-saved'},
      {'t':70,'type':'wheel','key':'models-detail-scroll','dy':4000},{'t':72,'type':'tap','key':'models-test'},{'t':79,'type':'mark','name':'models-tested-header'},{'t':81,'type':'tap','key':'models-toggle-reasoning'},{'t':83,'type':'wheel','key':'models-detail-scroll','dy':-4000},{'t':86,'type':'tap','key':'models-thinking-max-null'},{'t':88,'type':'tap','key':'models-save'},{'t':92,'type':'mark','name':'models-thinking-saved'},{'t':94,'type':'tap','key':'settings-close'},{'t':97,'type':'mark','name':'models-diagnostics-closed'}]
    if edges:
      Server.calls=[];Server.fail_discovery=True;Server.fail_test=True;Server.fail_catalog=False
      events=[{'t':6,'type':'tap','key':'settings'},{'t':9,'type':'tap','key':'settings-tab-models'},{'t':12,'type':'wheel','key':'models-detail-scroll','dy':-4000},{'t':15,'type':'tap','key':'models-discover'},{'t':20,'type':'mark','name':'discovery-error'},{'t':23,'type':'tap','key':'models-discover'},{'t':28,'type':'mark','name':'discovery-retry'},{'t':30,'type':'tap','key':'models-model-memory-fixture-0'},{'t':33,'type':'tap','key':'models-test'},{'t':38,'type':'mark','name':'connection-error'},{'t':41,'type':'tap','key':'models-test'},{'t':46,'type':'mark','name':'connection-retry'},{'t':48,'type':'wheel','key':'models-detail-scroll','dy':4000},{'t':51,'type':'tap','key':'models-catalog-fill'},{'t':56,'type':'mark','name':'catalog-filled'},{'t':58,'type':'tap','key':'models-save'},{'t':62,'type':'mark','name':'catalog-saved'},{'t':65,'type':'tap','key':'models-catalog-undo'},{'t':68,'type':'tap','key':'models-save'},{'t':72,'type':'mark','name':'catalog-undone'},{'t':75,'type':'tap','key':'models-catalog-fill'},{'t':80,'type':'mark','name':'catalog-cached'},{'t':83,'type':'tap','key':'models-catalog-undo'},{'t':86,'type':'tap','key':'models-save'},{'t':90,'type':'tap','key':'settings-close'},{'t':93,'type':'mark','name':'diagnostics-edges-closed'}]
      events.extend([{'t':18,'type':'wheel','key':'models-detail-scroll','dy':-4000},{'t':26,'type':'wheel','key':'models-detail-scroll','dy':-4000}]);events.sort(key=lambda event:event['t'])
    script=work/'actions.json';script.write_text(json.dumps({'events':events}),encoding='utf8');env=dict(os.environ)
    for key in list(env):
      if key.upper().startswith(('PI_','XDG_','WEBVIEW2_')) or any(word in key.upper() for word in ['API_KEY','TOKEN','SECRET','PASSWORD','CREDENTIAL','ELECTRON_RUN_AS_NODE']):env.pop(key,None)
    env.pop('NODE_PATH',None);env.pop('NODE_OPTIONS',None);env.update(HOME=str(home),USERPROFILE=str(home),APPDATA=str(home/'roaming'),LOCALAPPDATA=str(home/'local'),PI_CODING_AGENT_DIR=str(agent),PI_OFFLINE='1',PI_TELEMETRY='0',PI_NATIVE_CWD=str(project))
    if edges:env.update(PI_NATIVE_MODEL_CATALOG_FIXTURE='http://127.0.0.1:'+str(server.server_port),NODE_OPTIONS='--import="'+(ROOT/'tests/fixtures/native-model-catalog-preload.mjs').as_uri()+'"')
    launch=binary
    if binary in [ROOT/'native/target/debug/rust-pi.exe',ROOT/'native/target/release/rust-pi.exe']:
      env.update(PI_NATIVE_ROOT=str(ROOT),PI_NATIVE_NODE=subprocess.check_output(['where.exe','node'],text=True).splitlines()[0]);launch=work/'rust-pi.exe';shutil.copy2(binary,launch)
      for dll in binary.parent.glob('*.dll'):shutil.copy2(dll,launch.parent/dll.name)
    log=output/f'{size}-models-diagnostics.log'
    with log.open('w',encoding='utf8') as handle:
      ui=None
      process=None if reference_only else subprocess.Popen([str(launch),'--window-script',str(script),'--size',size],cwd=project,env=env,stdout=handle,stderr=subprocess.STDOUT)
      electron=None
      if process and edges:
        ui_spec=importlib.util.spec_from_file_location('diagnostic_ui',ROOT/'tests/native-status-window.py');ui_helpers=importlib.util.module_from_spec(ui_spec);ui_spec.loader.exec_module(ui_helpers);ui=ui_helpers.NativeUi(process)
      try:
        for marker in ([] if reference_only else [event['name'] for event in events if event.get('type')=='mark']):
          resources.wait_for(process,log,marker);current=json.loads(models_file.read_text(encoding='utf8'));provider=current['providers']['memory-fixture'];assert provider['headers']['X-Provider']=='dummy-provider-header';assert provider['models'][0]['custom']=='retained'
          if edges:
            if ui and marker in ['discovery-error','connection-error','connection-retry']:
              ui.command(contains={'discovery-error':'操作未完成，请重试。','connection-error':'HTTP 503','connection-retry':'HTTP 200'}[marker])
              snapshot=ui.command('snapshot',pattern='操作未完成|HTTP|fixture');(output/f'{size}-{marker}-controls.json').write_text(json.dumps(snapshot,ensure_ascii=False,indent=2),encoding='utf8')
            if marker=='discovery-error':assert len([call for call in Server.calls if call['path']=='/v1/models'])==1,Server.calls;Server.fail_discovery=False
            if marker=='discovery-retry':assert len([call for call in Server.calls if call['path']=='/v1/models'])==2,Server.calls
            if marker=='connection-error':assert len([call for call in Server.calls if 'body' in call])==1,Server.calls;Server.fail_test=False
            if marker=='connection-retry':assert len([call for call in Server.calls if 'body' in call])==2,Server.calls
            if marker=='catalog-saved':assert provider['models'][0]['cost']=={'input':1.25,'output':5,'cacheRead':.25,'cacheWrite':.5},provider;assert provider['models'][0]['name']=='Memory fixture' and provider['models'][0]['reasoning'] is False,provider
            if marker in ['catalog-undone','diagnostics-edges-closed']:assert 'cost' not in provider['models'][0],provider
            if marker in ['catalog-filled','catalog-saved','catalog-undone','catalog-cached','diagnostics-edges-closed']:assert len([call for call in Server.calls if call['path']=='/catalog'])==1,Server.calls
            if marker=='catalog-undone':Server.fail_catalog=True
            resources.helpers.capture_native(process,output/f'{size}-{marker}.png');print(json.dumps({'size':size,'step':marker}),flush=True);continue
          if marker=='models-discovered':assert any(call['path']=='/v1/models' for call in Server.calls),Server.calls
          if marker not in ['models-discovered']:assert any(model['id']=='discovered-model' for model in provider['models']),provider['models']
          if marker in ['models-tested','models-header-hidden','models-header-saved','models-tested-header','models-thinking-saved','models-diagnostics-closed']:
            requests=[call for call in Server.calls if 'body' in call];assert requests and requests[0]['body']['messages'][-1]['content']=='Reply with OK only.',requests
          if marker in ['models-header-saved','models-tested-header','models-thinking-saved','models-diagnostics-closed']:assert provider['models'][0]['headers']['X-Model']=='dummy-model-header',provider['models'][0]
          if marker in ['models-thinking-saved','models-diagnostics-closed']:
            model=provider['models'][0];assert model['reasoning'] is True and model['thinkingLevelMap']['max'] is None and model['thinkingLevelMap']['high']=='high',model
          if marker=='models-tested-header':
            request=[call for call in Server.calls if 'body' in call][-1];headers={k.lower():v for k,v in request['headers'].items()};assert headers['x-model']=='dummy-model-header' and headers['x-provider']=='dummy-provider-header',headers
          resources.helpers.capture_native(process,output/f'{size}-{marker}.png');print(json.dumps({'size':size,'step':marker}),flush=True)
        if edges and reference:
          if process:resources.helpers.close_window(process)
          Server.calls=[];Server.fail_discovery=True;Server.fail_test=True;Server.fail_catalog=False
          electron=resources.helpers.Electron(env,work);width,height=map(int,size.split('x'));electron.command('resize',width=width,height=height);electron.command('settings-nav-open');electron.command('settings-nav-section',label='模型');electron.command('settings-action',action='select',name='memory-fixture')
          electron.command('settings-action',label='导入模型...',contains='操作未完成，请重试。');electron.command('capture',path=str(output/f'{size}-electron-discovery-error.png'));Server.fail_discovery=False;electron.command('settings-action',label='导入模型...',contains='discovered-model');electron.command('capture',path=str(output/f'{size}-electron-discovery-retry.png'))
          electron.command('settings-action',action='select',name='fixture-model');electron.command('settings-action',label='测试',contains='fixture-connection-503');electron.command('capture',path=str(output/f'{size}-electron-connection-error.png'));Server.fail_test=False;electron.command('settings-action',label='测试');deadline=time.monotonic()+15
          while len([call for call in Server.calls if 'body' in call])<2 and time.monotonic()<deadline:time.sleep(.1)
          assert len([call for call in Server.calls if 'body' in call])==2,Server.calls
          electron.command('settings-action',label='填入模型信息');electron.command('settings-action',label='撤销');electron.command('settings-action',label='保存');time.sleep(.5);assert 'cost' not in json.loads(models_file.read_text(encoding='utf8'))['providers']['memory-fixture']['models'][0]
          Server.fail_catalog=True;electron.command('settings-action',label='填入模型信息');electron.command('settings-action',label='保存');deadline=time.monotonic()+10
          while 'cost' not in json.loads(models_file.read_text(encoding='utf8'))['providers']['memory-fixture']['models'][0] and time.monotonic()<deadline:time.sleep(.1)
          assert json.loads(models_file.read_text(encoding='utf8'))['providers']['memory-fixture']['models'][0]['cost']['input']==1.25
          assert len([call for call in Server.calls if call['path']=='/catalog'])==1,Server.calls
          electron.command('capture',path=str(output/f'{size}-electron-catalog-cached.png'));electron.command('settings-action',label='撤销');electron.command('settings-action',label='保存');time.sleep(.5);assert 'cost' not in json.loads(models_file.read_text(encoding='utf8'))['providers']['memory-fixture']['models'][0];electron.close();electron=None
          print(json.dumps({'reference':'Electron','size':size,'edges':'passed'}),flush=True)
      except Exception:
        if process and process.poll() is None:resources.helpers.capture_native(process,output/f'{size}-failure.png')
        print('Retained fixture: '+str(work),flush=True);raise
      finally:
        if ui:ui.close()
        if electron:
          try:electron.command('capture',path=str(output/f'{size}-electron-failure.png'))
          except Exception:pass
          electron.close()
        (work/'requests.json').write_text(json.dumps(Server.calls,ensure_ascii=False,indent=2),encoding='utf8')
        if process:resources.helpers.close_window(process)
        server.shutdown();server.server_close()
    print(json.dumps({'size':size,'edges':edges,'passed':(['discovery-error-retry','connection-error-retry','catalog-fills-missing-only','catalog-save','catalog-undo','catalog-cache'] if edges else ['provider-discovery','filtered-add','existing-model-preserved','local-connection-test','protected-model-header','real-header-request','thinking-level-disable']),'workspace':str(work)},ensure_ascii=False),flush=True)
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--native-exe',type=lambda value:Path(value).resolve(),default=ROOT/'native/target/debug/rust-pi.exe');p.add_argument('--output',type=lambda value:Path(value).resolve(),default=ROOT/'artifacts/native-validation/model-diagnostics');p.add_argument('--edges',action='store_true');p.add_argument('--reference',action='store_true');p.add_argument('--reference-only',action='store_true');p.add_argument('--size',default='900x650');args=p.parse_args();args.output.mkdir(parents=True,exist_ok=True);run(args.native_exe,args.output,args.size,args.edges,args.reference or args.reference_only,args.reference_only)

import argparse,http.server,importlib.util,json,subprocess,tempfile,threading,time
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('branding',ROOT/'tests/native-branding-window.py');branding=importlib.util.module_from_spec(spec);spec.loader.exec_module(branding);helpers=branding.resources.helpers;wait=branding.helpers.until
PAGE='''<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="default-src 'none';script-src 'unsafe-inline';style-src 'unsafe-inline'"><style>body{font:20px sans-serif}button{font:inherit;padding:16px}</style></head><body><h1>本地 HTML 交互</h1><button id="increment">增加计数</button><p id="count">COUNT_0</p><p id="safety"></p><script>
let n=0;increment.onclick=()=>count.textContent='COUNT_'+(++n);
let parentDenied=false,storageDenied=false;try{void parent.document.body}catch{parentDenied=true}try{localStorage.setItem('sandbox-test','1')}catch{storageDenied=true}
safety.textContent=parentDenied&&storageDenied&&typeof require==='undefined'?'SANDBOX_ISOLATED':'SANDBOX_FAILED';
</script></body></html>'''

def verify(process,output,prefix):
    ui=branding.helpers.helpers.NativeUi(process)
    try:
        ui.command(contains='COUNT_0')
        for number in range(1,4):ui.command('invoke',role='Button',name='增加计数');time.sleep(.15);ui.command(contains='COUNT_0')
        assert not ui.command('snapshot',role='Text',pattern='SANDBOX_ISOLATED|SANDBOX_FAILED|COUNT_[123]')['items'],'Inline script unexpectedly ran under desktop CSP'
        helpers.capture_native(process,output/f'{prefix}-interactive.png')
        return {'counter':0,'clicks':3,'inlineScript':'blocked-by-inherited-desktop-csp','fixtureNetworkCsp':"default-src 'none'"}
    finally:ui.close()

class Images(http.server.BaseHTTPRequestHandler):
    requests=0
    def log_message(self,*_):pass
    def do_GET(self):
        type(self).requests+=1;self.send_response(204);self.end_headers()

def run(binary,size,output,reference):
    work=Path(tempfile.mkdtemp(prefix='pi-native-html-sandbox-'));project,env=branding.isolated(work,'zh-CN','light');page=project/'交互.html';server=http.server.ThreadingHTTPServer(('127.0.0.1',0),Images);threading.Thread(target=server.serve_forever,daemon=True).start();Images.requests=0
    origin=f'http://127.0.0.1:{server.server_port}';page.write_text(PAGE.replace("default-src 'none';script-src","default-src 'none';img-src "+origin+";script-src").replace('<h1>',f'<img src="{origin}/blocked-image.png" alt="远程图片已阻止"><h1>'),encoding='utf8');script=work/'actions.json';script.write_text(json.dumps({'events':[{'t':6,'type':'tap','key':str(project)+'/交互.html'},{'t':12,'type':'mark','name':'html-open'}]}),encoding='utf8');log=output/f'{size}-native.log'
    try:
        with log.open('w',encoding='utf8')as handle:
            process=subprocess.Popen([str(binary),'--size',size,'--window-script',str(script)],cwd=project,env=env,stdout=handle,stderr=subprocess.STDOUT)
            try:
                branding.resources.wait_for(process,log,'html-open');result=verify(process,output,size+'-native');assert Images.requests==0,{'unexpectedImageRequests':Images.requests};print(json.dumps({'native':result,'size':size}),flush=True)
            except Exception:
                if process.poll()is None:helpers.capture_native(process,output/f'{size}-native-failure.png')
                print('Retained fixture: '+str(work),flush=True);raise
            finally:helpers.close_window(process)
        if reference:
            electron=helpers.Electron(env,work)
            try:
                width,height=map(int,size.split('x'));electron.command('resize',width=width,height=height);electron.command('file-open',path=str(page));result=verify(electron.process,output,size+'-electron');assert Images.requests==0,{'unexpectedImageRequests':Images.requests};print(json.dumps({'reference':'Electron','result':result,'size':size}),flush=True)
            finally:electron.close()
    finally:
        page.unlink(missing_ok=True);server.shutdown();server.server_close()
    print(json.dumps({'passed':['real-button-three-clicks','inline-script-blocked-like-original','off-origin-image-zero-requests'],'size':size,'fixture':str(work)}),flush=True)

if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--native-exe',type=lambda v:Path(v).resolve(),required=True);p.add_argument('--size',default='900x650');p.add_argument('--reference',action='store_true');p.add_argument('--output',type=lambda v:Path(v).resolve(),required=True);a=p.parse_args();a.output.mkdir(parents=True,exist_ok=True);run(a.native_exe,a.size,a.output,a.reference)

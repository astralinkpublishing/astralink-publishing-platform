"""Serve existing staging bundles on three Cloud Shell Web Preview ports."""
import functools
import http.server
import json
import mimetypes
import os
from pathlib import Path
import re
import subprocess
import sys
import threading
import time
from urllib.parse import unquote, urlsplit, parse_qs, urlencode

import requests

PROJECT='spartan-monument-v7cdj'
SUFFIX='-staging-709922153883.asia-east1.run.app'
API='https://astralink-publishing'+SUFFIX
PORTS={'website':8080,'admin':8081,'author':8082}
ORIGINS={k:'https://astralink-'+k+SUFFIX for k in PORTS}
HEALTH='/api/v1/staging/health'
PLANS='/api/v1/website-publishing-plans'
INTAKE='/api/v1/website-publishing-requests'
LOCK=threading.Lock()


def endpoints(host):
    if not re.fullmatch(r'[a-zA-Z0-9.-]+',host) or '..' in host or '.' not in host:
        raise SystemExit('Open Google Cloud Shell with Web Preview enabled.')
    return {k:f'https://{v}-{host}' for k,v in PORTS.items()}


def roots(path):
    base=Path(path).resolve(strict=True)
    result={}
    for name in PORTS:
        app='main' if name=='website' else 'admin'
        folder=base/'apps'/app/('dist-staging-'+name)
        if not (folder/'index.html').is_file() or not folder.resolve().is_relative_to(base):
            raise SystemExit('Missing staging output: '+name)
        result[name]=folder.resolve()
    if '/author-portal/assets/' not in (result['author']/'index.html').read_text():
        raise SystemExit('Rebuild the staging author client with --base=/author-portal/')
    return result


@functools.lru_cache(maxsize=1)
def identity(period):
    return subprocess.check_output(['gcloud','--quiet','--project='+PROJECT,'auth','print-identity-token'],
                                   text=True,stderr=subprocess.DEVNULL).strip()


def upstream(name,path,token,body=None,key=None):
    with LOCK:
        auth=identity(int(time.time()//1200))
    headers={'X-Serverless-Authorization':'Bearer '+auth,'Origin':ORIGINS[name]}
    if token:
        headers['Authorization']=token
    if body is not None:
        assert name=='website' and path==INTAKE
        headers.update({'Content-Type':'application/json','Idempotency-Key':key})
        return requests.post(API+INTAKE,headers=headers,data=body,timeout=40,allow_redirects=False)
    return requests.get(API+path,headers=headers,timeout=40,allow_redirects=False)


def bridge(enabled=False):
    # Firebase bearer token and Cloud Shell session use separate headers.
    return ("""<script>
    (() => {
      const original = window.fetch.bind(window);
      window.fetch = (input, init) => {
        const url = new URL(input instanceof Request ? input.url : input, location.href);
        if (url.origin !== API_ORIGIN) return original(input, init);
        const req = new Request(input, init);
        if (INTAKE_ENABLED && req.method === 'POST' && url.pathname==='/api/v1/website-publishing-requests' && !url.search)
          return req.text().then(payload=>original(url.pathname, {
            method:'POST',headers:{'X-Astralink-Session':req.headers.get('Authorization')||'',
              'Content-Type':'application/json','Idempotency-Key':req.headers.get('Idempotency-Key')||''},
            body:payload,signal:req.signal,credentials:'same-origin',redirect:'error',cache:'no-store'
          }));
        if (req.method !== 'GET' || !url.pathname.startsWith('/api/v1/'))
          return Promise.resolve(Response.json({code:'READ_ONLY_PREVIEW',error:'This action is disabled in the private preview.'}, {status:403}));
        return original(url.pathname+url.search, {
          headers:{'X-Astralink-Session':req.headers.get('Authorization')||''},
          signal:req.signal,credentials:'same-origin',redirect:'error',cache:'no-store'
        });
      };
    })();
    </script>""".replace('API_ORIGIN',json.dumps(API)).replace('INTAKE_ENABLED',json.dumps(enabled))).encode()


class Preview(http.server.BaseHTTPRequestHandler):
    def log_message(self,*args):
        pass

    def send(self,status,body=b'',mime='text/plain'):
        self.send_response(status)
        self.send_header('Content-Type',mime)
        self.send_header('Content-Length',str(len(body)))
        self.send_header('Cache-Control','no-store')
        self.send_header('Referrer-Policy','no-referrer')
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('Content-Security-Policy',"connect-src 'self' https://identitytoolkit.googleapis.com https://securetoken.googleapis.com; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        site=self.server.site
        origin=self.server.urls[site]
        if self.headers.get('Origin',origin)!=origin or self.headers.get('Sec-Fetch-Site')=='cross-site' and self.headers.get('Sec-Fetch-Mode')!='navigate':
            return self.send(403)
        parsed=urlsplit(self.path)
        path=unquote(parsed.path)
        if parsed.netloc or parsed.scheme or '..' in path.split('/') or chr(92) in path or chr(0) in path:
            return self.send(400)
        if path.startswith('/api/'):
            if not re.fullmatch('/api/v1/[A-Za-z0-9_./-]+',parsed.path) or len(self.path)>4096:
                return self.send(400)
            bearer=self.headers.get('X-Astralink-Session','')
            if path!=HEALTH and not re.fullmatch(r'Bearer [a-zA-Z0-9_.-]{80,6000}',bearer):
                return self.send(401,b'{"code":"UNAUTHENTICATED"}','application/json')
            try:
                res=upstream(site,self.path,bearer)
                if res.is_redirect or not res.headers.get('Content-Type','').startswith('application/json'):
                    return self.send(502)
                return self.send(res.status_code,res.content,'application/json')
            except (requests.RequestException,subprocess.SubprocessError):
                return self.send(502)
        # Firebase browser sessions are origin-specific. Only forward known sections.
        if site=='author':
            params=parse_qs(parsed.query)
            section=params.get('section',['projects'])[0]
            if section not in ('agreements','projects','payments','royalties','documents','plans','support','profile'):
                section='projects'
            query={'section':section}
            key={'projects':'project','plans':'plan','agreements':'agreement','payments':'agreement'}.get(section)
            if key and re.fullmatch('[a-zA-Z0-9_-]{1,128}',params.get(key,[''])[0]):
                query[key]=params[key][0]
            self.send_response(302)
            self.send_header('Location',self.server.urls['website']+'/account/publishing/?'+urlencode(query)+'#')
            self.send_header('Cache-Control','no-store')
            self.send_header('Referrer-Policy','no-referrer')
            self.end_headers()
            return
        root=self.server.root
        if site=='website':
            if path in ('/account/publishing','/account/publishing/','/author-portal','/author-portal/'):
                root,path=self.server.author_root,'/index.html'
            elif path.startswith('/author-portal/'):
                root,path=self.server.author_root,path[len('/author-portal'):]
        target=(root/path.lstrip('/')).resolve()
        if not target.is_relative_to(root) or target.suffix in ('.map','.env'):
            return self.send(403)
        if not target.is_file():
            if target.suffix:
                return self.send(404)
            target=root/'index.html'
        body=target.read_bytes()
        if target.suffix in ('.html','.js','.mjs'):
            for name,source in ORIGINS.items():
                body=body.replace(source.encode(),self.server.urls[name].encode())
        if target.suffix=='.html':
            body=re.sub(b'<head[^>]*>',lambda m:m[0]+bridge(bool(getattr(self.server,'intake_until',0) and site=='website')),body,count=1,flags=re.I)
        self.send(200,body,mimetypes.guess_type(str(target))[0] or 'application/octet-stream')

    def do_POST(self):
        if (self.server.site!='website' or self.path!=INTAKE or
            time.time()>=getattr(self.server,'intake_until',0) or
            self.headers.get('Origin')!=self.server.urls['website'] or
            self.headers.get('Sec-Fetch-Site')!='same-origin'):
            return self.blocked()
        token=self.headers.get('X-Astralink-Session','')
        key=self.headers.get('Idempotency-Key','')
        size=self.headers.get('Content-Length','')
        if not re.fullmatch(r'Bearer [a-zA-Z0-9_.-]{80,6000}',token):
            return self.send(401)
        if (not re.fullmatch('[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}',key) or
            self.headers.get_content_type()!='application/json' or self.headers.get('Transfer-Encoding') or
            not re.fullmatch('[0-9]{1,5}',size) or not 1<=int(size)<=32768):
            return self.send(400)
        try:
            data=json.loads(self.rfile.read(int(size)).decode('utf-8'))
            if not isinstance(data,dict) or data.get('planId')!='astralink_razorpay_test_v1' or str(data.get('planVersion'))!='1':
                return self.blocked()
            body=json.dumps(data,allow_nan=False).encode()
        except (ValueError,RecursionError):
            return self.send(400)
        try:
            res=upstream('website',INTAKE,token,body,key)
            if res.is_redirect or not res.headers.get('Content-Type','').startswith('application/json'):
                return self.send(502)
            return self.send(res.status_code,res.content,'application/json')
        except (requests.RequestException,subprocess.SubprocessError):
            return self.send(502)

    def blocked(self):
        self.send(403,b'{"code":"READ_ONLY_PREVIEW"}','application/json')

    do_DELETE=do_PUT=do_PATCH=blocked


def serve(base,intake_until=0):
    urls=endpoints(os.environ.get('WEB_HOST',''))
    folders=roots(base)
    servers=[]
    try:
        for name,port in PORTS.items():
            server=http.server.ThreadingHTTPServer(('127.0.0.1',port),Preview)
            servers.append(server)
            server.intake_until=intake_until
            server.author_root=folders["author"]
            server.root,server.site,server.urls=folders[name],name,urls
            threading.Thread(target=server.serve_forever,daemon=True).start()
            local='http://127.0.0.1:'+str(port)
            page=requests.get(local+'/',timeout=10,allow_redirects=False)
            if name=='author':
                if page.headers.get('Location')!=urls['website']+'/account/publishing/?section=projects#':
                    raise SystemExit('Author redirect failed')
            elif bridge(bool(intake_until and name=="website")) not in page.content:
                raise SystemExit('Preview entry point failed: '+name)
            health=requests.get(local+HEALTH,timeout=50)
            if health.status_code!=200 or health.json()!={'status':'ok','environment':'staging'}:
                raise SystemExit('Private health failed: '+name+' HTTP '+str(health.status_code))
        print('Test plan request only.' if intake_until else 'Read-only previews.', 'Synthetic accounts only. Ctrl+C stops all three.')
        for name,url in urls.items():
            print(name,url)
        threading.Event().wait()
    except KeyboardInterrupt:
        pass
    finally:
        for server in servers:
            server.server_close()


if __name__=='__main__':
    serve(sys.argv[1])

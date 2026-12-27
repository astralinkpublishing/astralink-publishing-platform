import http.server
import runpy
import tempfile
import threading
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import requests

preview=runpy.run_path(str(Path(__file__).with_name('preview-private.py')))
handler=preview['Preview']


class PreviewTest(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root=Path(tmp.name)
        self.urls=preview['endpoints']('preview.example.org')
        for site in self.urls:
            folder=root/'apps'/('main' if site=='website' else 'admin')/('dist-staging-'+site)
            folder.mkdir(parents=True)
            (folder/'index.html').write_text('<html><head></head>'+preview['ORIGINS']['author']+'</html>')
        (folder/'index.html').write_text('<head></head>/author-portal/assets/main.js')
        (folder/'assets').mkdir()
        (folder/'assets/main.js').write_text('mounted')
        srv=http.server.ThreadingHTTPServer(('127.0.0.1',0),handler)
        srv.root,srv.site,srv.urls=preview['roots'](root)['website'],'website',self.urls
        self.srv=srv
        srv.author_root=preview['roots'](root)['author']
        threading.Thread(target=srv.serve_forever,daemon=True).start()
        self.addCleanup(srv.server_close)
        self.addCleanup(srv.shutdown)
        self.base='http://127.0.0.1:'+str(srv.server_port)

    def test_static(self):
        result=requests.get(self.base+'/account')
        self.assertIn(self.urls['author'],result.text)
        self.assertIn(preview['bridge'](),result.content)
        self.assertIn("connect-src 'self'",result.headers['Content-Security-Policy'])
        self.assertEqual(requests.get(self.base+'/%2e%2e%2fsecret').status_code,400)

    def test_mounted(self):
        self.assertIn('/author-portal/assets/',requests.get(self.base+'/account/publishing/?section=projects').text)
        self.assertEqual(requests.get(self.base+'/author-portal/assets/main.js').text,'mounted')
        self.assertEqual(requests.get(self.base+'/author-portal/%2e%2e/secret').status_code,400)
        self.srv.site='author'
        res=requests.get(self.base+'/?section=plans&plan=abc&next=evil&token=secret',allow_redirects=False)
        self.assertEqual(res.status_code,302)
        self.assertEqual(res.headers['Location'],self.urls['website']+'/account/publishing/?section=plans&plan=abc#')

    def test_intake(self):
        url=self.base+preview['INTAKE']
        payload={'planId':'astralink_razorpay_test_v1','planVersion':'1'}
        headers={'X-Astralink-Session':'Bearer '+'b'*100,'Sec-Fetch-Site':'same-origin',
                 'Origin':self.urls['website'],'Idempotency-Key':'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'}
        def post(target=url,data=payload,**changes):
            return requests.post(target,headers={**headers,**changes},json=data).status_code
        with patch.dict(handler.do_GET.__globals__,upstream=lambda *a: self.fail('Unexpected write')):
            self.assertEqual(post(),403)
            self.srv.intake_until=10**10
            self.assertEqual(post(Origin='https://astralink.in'),403)
            self.assertEqual(post(data={**payload,'planId':'Galaxy'}),403)
            self.assertEqual(post(**{'Idempotency-Key':''}),400)
            self.assertEqual(post(**{'X-Astralink-Session':''}),401)
            self.assertEqual(post(url+'/approve'),403)
            self.assertEqual(requests.put(url,json=payload,headers=headers).status_code,403)
            self.assertEqual(post(data={**payload,'requirements':'x'*33000}),400)
            self.srv.site='admin'
            self.assertEqual(post(),403)
            self.srv.site='website'
        def intake(site,path,token,body,key):
            self.assertEqual((site,path,token,key),('website',preview['INTAKE'],headers['X-Astralink-Session'],headers['Idempotency-Key']))
            self.assertEqual(__import__('json').loads(body),payload)
            return SimpleNamespace(is_redirect=False,headers={'Content-Type':'application/json'},status_code=201,content=b'{}')
        with patch.dict(handler.do_GET.__globals__,upstream=intake):
            self.assertEqual(post(),201)

    def test_reads(self):
        url=self.base+preview['PLANS']
        self.assertEqual(requests.get(url).status_code,401)
        self.assertEqual(requests.post(url).status_code,403)
        self.assertEqual(requests.get(url,headers={'Origin':'https://astralink.in'}).status_code,403)
        def upstream(site,path,token):
            self.assertEqual((site,path,token),('website',preview['PLANS'],'Bearer '+'a'*100))
            return SimpleNamespace(is_redirect=False,headers={'Content-Type':'application/json'},status_code=200,content=b'{}')
        with patch.dict(handler.do_GET.__globals__,upstream=upstream):
            self.assertEqual(requests.get(url,headers={'X-Astralink-Session':'Bearer '+'a'*100}).status_code,200)


if __name__=='__main__':
    unittest.main()

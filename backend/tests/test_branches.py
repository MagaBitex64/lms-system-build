import io
import os
import unittest
from PIL import Image
from tests import test_release as release


@unittest.skipUnless(os.environ.get('RUN_RELEASE_TESTS') == '1', 'Disposable auditdb required')
class BranchTests(unittest.IsolatedAsyncioTestCase):
    asyncSetUp = release.ReleaseTests.asyncSetUp
    cleanup = release.ReleaseTests.cleanup
    request = release.ReleaseTests.request

    async def test_branch_publication_validation_and_media(self):
        endpoint = '/admin/landing'
        initial = (await self.request('GET', endpoint, 'admin')).json()
        branch = initial['draft']['branches'][0]
        self.assertEqual(branch['whatsapp'], '77474794383')
        self.assertEqual(len((await self.client.get('/public/landing')).json()['branches']), 1)
        for role in ('student', 'teacher'):
            response = await self.request('PUT', endpoint+'/draft', role, json={'revision':initial['revision'],'content':initial['draft']})
            self.assertEqual(response.status_code,403)
        image = io.BytesIO()
        Image.new('RGB',(100,100),'blue').save(image,'PNG')
        uploaded = await self.request('POST',endpoint+'/media','admin',files={'photo':('test.png',image.getvalue(),'image/png')})
        self.assertEqual(uploaded.status_code,200,uploaded.text)
        path=uploaded.json()['photo']
        for invalid in ({'latitude':91},{'route_url':'javascript:alert(1)'},{'timezone':'unknown'},{'whatsapp':'+123'},{'hours':{'mon':['18:00','09:00']}}):
            content=initial['draft']|{'branches':[branch|invalid]}
            result=await self.request('PUT',endpoint+'/draft','admin',json={'revision':initial['revision'],'content':content})
            self.assertEqual(result.status_code,422,result.text)
        second=branch|{'id':'qa-branch','city':'QA','latitude':43.2,'longitude':76.9,'photo':path,'whatsapp':''}
        content=initial['draft']|{'branches':[second,branch|{'published':False}]}
        saved=await self.request('PUT',endpoint+'/draft','admin',json={'revision':initial['revision'],'content':content})
        self.assertEqual(saved.status_code,200,saved.text)
        self.assertEqual((await self.client.get(path)).status_code,404)
        self.assertEqual((await self.client.get('/public/landing')).json()['branches'][0]['id'],branch['id'])
        published=await self.request('POST',endpoint+'/publish','admin',json={'revision':saved.json()['revision']})
        self.assertEqual(published.status_code,200,published.text)
        self.assertEqual([r['id'] for r in (await self.client.get('/public/landing')).json()['branches']],['qa-branch'])
        self.assertEqual((await self.client.get(path)).status_code,200)
        state=(await self.request('GET',endpoint,'admin')).json()
        removed=await self.request('PUT',endpoint+'/draft','admin',json={'revision':state['revision'],'content':state['draft']|{'branches':[]}})
        self.assertEqual(removed.status_code,200,removed.text)
        empty=await self.request('POST',endpoint+'/publish','admin',json={'revision':removed.json()['revision']})
        self.assertEqual(empty.status_code,200,empty.text)
        self.assertEqual((await self.client.get('/public/landing')).json()['branches'],[])
        self.assertEqual((await self.client.get(path)).status_code,404)
        state=(await self.request('GET',endpoint,'admin')).json()
        restored=await self.request('POST',endpoint+'/rollback/'+str(state['history'][-1]['id']),'admin',json={'revision':state['revision']})
        self.assertEqual(restored.status_code,200,restored.text)
        self.assertEqual((await self.client.get('/public/landing')).json()['branches'],[branch])

import io
import os
import unittest
from PIL import Image
from tests import test_release as release


@unittest.skipUnless(os.environ.get('RUN_RELEASE_TESTS') == '1', 'Disposable auditdb required')
class LandingTests(unittest.IsolatedAsyncioTestCase):
    asyncSetUp = release.ReleaseTests.asyncSetUp
    cleanup = release.ReleaseTests.cleanup
    request = release.ReleaseTests.request

    async def test_draft_publication_media_permissions_and_rollback(self):
        endpoint = '/admin/landing'
        public = '/public/landing'
        self.assertEqual((await self.client.get(endpoint)).status_code, 401)
        for role in ('teacher', 'student'):
            self.assertEqual((await self.request('GET', endpoint, role)).status_code, 403)
            self.assertEqual((await self.request('POST', endpoint+'/publish', role, json={'revision':0})).status_code,403)
        initial = (await self.request('GET', endpoint, 'admin')).json()
        self.assertEqual(len(initial['draft']['teachers']), 10)
        self.assertEqual(len(initial['results']), 4)
        image = io.BytesIO()
        Image.new('RGB', (100,100), 'blue').save(image,'PNG')
        uploaded = await self.request('POST',endpoint+'/media','admin',files={'photo':('test.png',image.getvalue(),'image/png')})
        self.assertEqual(uploaded.status_code,200,uploaded.text)
        path = uploaded.json()['photo']
        self.assertEqual((await self.client.get(path)).status_code,404)
        draft = initial['draft']
        teacher = draft['teachers'][0] | {'id':'qa-teacher','full_name':'QA teacher','photo':path,'crop_y':42}
        draft['teachers'].append(teacher)
        graduate = initial['results'][0] | {'id':-1,'full_name':'QA graduate','photo':path,'zoom':150}
        response = await self.request('PUT',endpoint+'/draft','admin',json={'revision':initial['revision'],'content':draft,'results':initial['results']+[graduate]})
        self.assertEqual(response.status_code,200,response.text)
        saved=response.json()
        self.assertEqual(len((await self.client.get(public)).json()['teachers']),10)
        self.assertEqual(len((await self.client.get('/public/student-results')).json()),4)
        self.assertEqual((await self.request('POST',endpoint+'/publish','admin',json={'revision':0})).status_code,409)
        published=await self.request('POST',endpoint+'/publish','admin',json={'revision':saved['revision']})
        self.assertEqual(published.status_code,200,published.text)
        self.assertEqual(len((await self.client.get(public)).json()['teachers']),11)
        self.assertEqual((await self.client.get(path)).status_code,200)
        result=(await self.client.get('/public/student-results')).json()[-1]
        self.assertEqual(result['zoom'],150)
        self.assertEqual(result['photo'],path)
        state=(await self.request('GET',endpoint,'admin')).json()
        rollback=await self.request('POST',endpoint+'/rollback/'+str(state['history'][0]['id']),'admin',json={'revision':state['revision']})
        self.assertEqual(rollback.status_code,200,rollback.text)
        self.assertEqual(len((await self.client.get(public)).json()['teachers']),10)
        self.assertEqual(len((await self.client.get('/public/student-results')).json()),4)
        self.assertEqual((await self.client.get(path)).status_code,404)

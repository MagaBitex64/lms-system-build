import io
import json
import os
import unittest
from unittest.mock import patch

from PIL import Image
import asyncpg
from scripts import init_db
from core.config import DATABASE_URL
from tests import test_release as release


@unittest.skipUnless(os.environ.get('RUN_RELEASE_TESTS') == '1', 'Disposable auditdb required')
class StudentResultTests(unittest.IsolatedAsyncioTestCase):
    asyncSetUp = release.ReleaseTests.asyncSetUp
    cleanup = release.ReleaseTests.cleanup
    request = release.ReleaseTests.request

    async def test_migration_and_crud_permissions(self):
        endpoint = '/admin/student-results'
        public = '/public/student-results'
        original = (await self.client.get(public)).json()
        self.assertEqual([r['score'] for r in original], [126, 124, 125, 121])
        for role in ('teacher', 'student'):
            self.assertEqual((await self.request('GET', endpoint, role)).status_code, 403)
            self.assertEqual((await self.request('POST', endpoint, role, data={'payload':'{}'})).status_code, 403)
        self.assertEqual((await self.client.get(endpoint)).status_code, 401)
        values = dict(full_name='QA graduate',score=120,subjects='Математика',published=False)
        async def write(method, path, values, image=None):
            return await self.request(method,path,'admin',data={'payload':json.dumps(values)},files={'photo':('portrait.png',image,'image/png')} if image else None)
        out=io.BytesIO()
        Image.new('RGB',(100,100),'blue').save(out,'PNG')
        photo=out.getvalue()
        for invalid in (-1,141,1.5):
            self.assertEqual((await write('POST',endpoint,values|{'score':invalid})).status_code,422)
        self.assertEqual((await write('POST',endpoint,values,b'not image')).status_code,422)
        self.assertEqual((await write('POST',endpoint,values|{'published':True})).status_code,422)
        created=await write('POST',endpoint,values,photo)
        self.assertEqual(created.status_code,200,created.text)
        row=created.json(); rid=row['id']; url=f'{endpoint}/{rid}'
        self.assertEqual(len((await self.client.get(public)).json()),4)
        self.assertEqual((await self.client.get(f'{public}/{rid}/photo')).status_code,404)
        self.assertEqual((await self.request('GET',url+'/photo','admin')).status_code,200)
        self.assertEqual((await write('PUT',url,values|{'published':True,'score':140},photo)).status_code,200)
        self.assertEqual((await self.client.get(f'{public}/{rid}/photo')).headers['content-type'],'image/jpeg')
        self.assertEqual((await self.request('POST',url+'/move','admin',json={'direction':-1})).status_code,200)
        self.assertEqual((await self.client.get(public)).json()[-2]['id'],rid)
        self.assertEqual((await write('PUT',url,values)).status_code,200)
        self.assertEqual(len((await self.client.get(public)).json()),4)
        self.assertEqual((await self.request('DELETE',url,'admin')).status_code,200)
        real_connect=asyncpg.connect
        async def connect(*args,**kwargs):
            kwargs['server_settings']={'search_path':self.schema}
            return await real_connect(*args,**kwargs)
        with patch.object(init_db.asyncpg,'connect',connect):
            await init_db.main()
        self.assertEqual((await self.client.get(public)).json(),original)
